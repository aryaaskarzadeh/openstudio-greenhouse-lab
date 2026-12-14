require 'json'
require 'tmpdir'
require 'rexml/document'
require_relative '../measures/greenhouse_doctor/measure'
require_relative '../measures/greenhouse_window_control/measure'
require_relative '../measures/greenhouse_performance_report/measure'
require_relative '../measures/persian_sunspace_retrofit/measure'
require_relative 'support/measure_outputs'

ROOT = File.expand_path('..', __dir__)
SETTINGS = JSON.parse(File.read(File.join(ROOT, 'site', 'studio-settings.json'), encoding: 'UTF-8'))
TMP = Dir.mktmpdir('doctor')
EPW = File.join(TMP, 'rasht.epw')
File.write(EPW, "LOCATION,Rasht,GIL,IRN,Synthetic test,401540,37.32,49.62,3.5,-26.0\nDESIGN CONDITIONS,0\nTYPICAL/EXTREME PERIODS,0\nGROUND TEMPERATURES,0\nHOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0\nCOMMENTS 1,Synthetic header only\nCOMMENTS 2\nDATA PERIODS,1,1,Data,Sunday,1/1,12/31\n")

def check(cond, msg)
  raise msg unless cond
end

# A measure run makes its OSRunner capture std::cout and std::cerr, saving the stream
# buffer in use, which may belong to the previous runner. Only incrementStep, reset or the
# destructor restore them, and a test runner has no workflow step to increment. Runners freed
# out of order by Ruby then write into a buffer that is already gone: heap corruption, seen
# as a segfault in OSRunner::restoreStreams or an abort when OpenStudio exits (Linux).
# So every run is closed here: keep a copy of the result, then reset the runner, which
# restores the streams in order. OSRunner#result returns a copy that survives the reset.
Finished = Struct.new(:result)

def finish(runner)
  result = runner.result
  runner.reset
  Finished.new(result)
end

def typed(arg, v)
  case arg.type.valueName
  when 'Double' then v.to_f
  when 'Integer' then v.to_i
  else v
  end
end

def apply_measure(measure, model, values)
  runner = OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args = OpenStudio::Measure.convertOSArgumentVectorToMap(measure.arguments(model))
  values.each do |id, v|
    x = args[id].clone
    raise "Cannot set #{id}" unless x.setValue(typed(x, v))
    args[id] = x
  end
  ok = measure.run(model, runner, args)
  done = finish(runner)
  check_registered_outputs(measure, done.result) if ok
  warn "ERR: #{done.result.errors.map(&:logMessage)}" unless ok
  ok
end

def workflow(epw: EPW, steps: [])
  wf = OpenStudio::WorkflowJSON.new
  wf.setWeatherFile(epw) if epw
  unless steps.empty?
    vec = OpenStudio::WorkflowStepVector.new
    steps.each do |dir, values|
      ms = OpenStudio::MeasureStep.new(dir)
      values.each { |k, v| ms.setArgument(k, v) }
      vec << ms
    end
    wf.setWorkflowSteps(vec)
  end
  wf
end

# Runs the doctor in a fresh folder and returns [ok, parsed doctor.json, runner, folder].
def run_doctor(model, values = {}, epw: EPW, steps: [])
  doctor = GreenhouseDoctor.new
  runner = OpenStudio::Measure::OSRunner.new(workflow(epw: epw, steps: steps))
  args = OpenStudio::Measure.convertOSArgumentVectorToMap(doctor.arguments(model))
  values.each do |id, v|
    x = args[id].clone
    raise "Cannot set #{id}" unless x.setValue(v)
    args[id] = x
  end
  dir = Dir.mktmpdir('run', TMP)
  before = model.to_s
  ok = Dir.chdir(dir) { doctor.run(model, runner, args) }
  runner = finish(runner)
  check_registered_outputs(doctor, runner.result)
  check(model.to_s == before, 'The doctor changed the model')
  doc = JSON.parse(File.read(File.join(dir, 'doctor.json'), encoding: 'UTF-8'))
  check_files(doc, dir)
  [ok, doc, runner, dir]
end

def check_files(doc, dir)
  check(doc['tool'] == 'greenhouse_doctor' && doc['version'] == '0.7.1', 'doctor.json header')
  check(%w[error warning info].all? { |s| doc['counts'][s].is_a?(Integer) }, 'doctor.json counts')
  doc['findings'].each do |f|
    %w[en fa].each do |l|
      %w[title explain fix].each { |k| check(!f[l][k].to_s.strip.empty?, "Empty #{l} #{k} for #{f['id']}") }
      check(!f[l].values.join.include?('%{'), "Unfilled placeholder in #{f['id']} #{l}")
    end
    check(f['fa']['title'].match?(/\p{Arabic}/), "fa title of #{f['id']} is not Persian")
  end
  html = File.read(File.join(dir, 'report.html'), encoding: 'UTF-8')
  check(html.start_with?('<!DOCTYPE html>'), 'report.html doctype')
  check(!html.include?('<script'), 'report.html must have no script')
  parsed = REXML::Document.new(html)
  check(parsed.root && parsed.root.name == 'html', 'report.html root')
  check(REXML::XPath.first(parsed, '//*[local-name()="title"]').text == 'Greenhouse Lab Model Doctor', 'report.html title')
  check(html.include?('dir="rtl" lang="fa"'), 'report.html Persian section')
end

def ids(doc)
  doc['findings'].map { |f| f['id'] }
end

def severity_of(doc, id)
  doc['findings'].find { |f| f['id'] == id }&.fetch('severity')
end

def check_clean(doc, label)
  bad = doc['findings'].reject { |f| f['severity'] == 'info' }
  check(bad.empty?, "#{label}: expected no errors or warnings, got #{bad.map { |f| "#{f['id']} (#{f['object']})" }.join(', ')}")
  check(doc['counts']['error'].zero? && doc['counts']['warning'].zero?, "#{label}: counts")
  check(!doc['findings'].any? { |f| f['id'] == 'check-failed' }, "#{label}: a check failed: #{doc['findings'].select { |f| f['id'] == 'check-failed' }.map { |f| "#{f['object']} #{f['details']['message']}" }.join('; ')}")
end

# site/Studio-01.osm is saved by SDK 3.11. An older SDK cuts its OS:Sizing:Zone fields on
# load, and SDK 3.10 on Linux then aborts at exit (heap corruption) after every check passed.
# Older SDKs load template T01 instead: the same Studio 01 saved at 3.10
# (tests/test_templates.py checks that its surfaces, windows and vertices are identical).
STUDIO_OSM =
  if Gem::Version.new(OpenStudio.openStudioVersion) < Gem::Version.new('3.11.0')
    File.join(ROOT, 'templates', 'T01_attached_sunspace', 'T01_attached_sunspace.osm')
  else
    File.join(ROOT, 'site', 'Studio-01.osm')
  end

def studio
  OpenStudio::Model::Model.load(STUDIO_OSM).get
end

# ---------------------------------------------------------------- catalog and arguments
CATALOG = GreenhouseDoctor::CATALOG
check(CATALOG.size > 40, 'Catalog is too small')
CATALOG.each do |id, e|
  check(id.match?(/\A[a-z0-9]+(-[a-z0-9]+)*\z/), "Id is not kebab-case: #{id}")
  check(%w[error warning info].include?(e[:severity]), "Severity of #{id}")
  %i[title explain fix].each do |k|
    check(!e[:en][k].to_s.empty? && !e[:fa][k].to_s.empty?, "Empty #{k} for #{id}")
  end
  check(e[:en].values.join.scan(/%\{(\w+)\}/).flatten.uniq.sort == e[:fa].values.join.scan(/%\{(\w+)\}/).flatten.uniq.sort, "Placeholders differ between en and fa for #{id}")
  check(e[:fa][:title].match?(/\p{Arabic}/), "fa title of #{id} is not Persian")
end

doctor = GreenhouseDoctor.new
m0 = studio
args = doctor.arguments(m0)
check(args.map(&:name) == %w[check_zone expect_free_running stop_on_errors message_language], 'Doctor argument names')
check(args.none? { |a| a.description.to_s.strip.empty? || a.displayName.to_s.strip.empty? }, 'Doctor argument lacks help')
zone_arg = args.find { |a| a.name == 'check_zone' }
check(zone_arg.defaultValueAsString == 'auto' && !zone_arg.required && zone_arg.modelDependent, 'check_zone must default to auto and be optional')
check(zone_arg.choiceValues.to_a == ['auto'] + m0.getThermalZones.map(&:nameString).sort, 'check_zone choices')
check(args.find { |a| a.name == 'message_language' }.choiceValues.to_a == %w[English Persian], 'message_language choices')
check(!args.find { |a| a.name == 'stop_on_errors' }.defaultValueAsBool && args.find { |a| a.name == 'expect_free_running' }.defaultValueAsBool, 'Bool defaults')

# ---------------------------------------------------------------- clean model: Studio 01
ok, doc, runner, = run_doctor(studio)
check(ok, 'Studio 01: run failed')
check_clean(doc, 'Studio 01')
check(%w[weather-ok sunspace-selected].all? { |i| ids(doc).include?(i) }, 'Studio 01: missing pass findings')
check(doc['sunspace_zone'] == 'Sunspace', "Studio 01: auto zone was #{doc['sunspace_zone']}")
check(doc['model'] == studio.building.get.nameString, 'Studio 01: model name')
check(runner.result.warnings.empty? && !runner.result.info.empty?, 'Studio 01: runner messages')
check(runner.result.info.any? { |i| i.logMessage.start_with?('[weather-ok] ') }, 'Studio 01: runner message format')

# Persian runner messages
ok, _, runner, = run_doctor(studio, { 'message_language' => 'Persian' })
check(ok && runner.result.info.any? { |i| i.logMessage.match?(/\p{Arabic}/) }, 'Persian runner messages')

# explicit zone, zone with no glazing
ok, doc, = run_doctor(studio, { 'check_zone' => 'Studio' })
check(ok && doc['sunspace_zone'] == 'Studio', 'Explicit zone')

# location checks against the Rasht EPW
m = studio
site = m.getSite
site.setLatitude(35.7); site.setLongitude(51.4); site.setTimeZone(3.5)
_, doc, = run_doctor(m)
check(severity_of(doc, 'location-mismatch') == 'warning', 'Far Site was not reported')
check(!ids(doc).include?('timezone-mismatch'), 'Same time zone reported')
site.setLatitude(37.3); site.setLongitude(49.6); site.setTimeZone(1.0)
_, doc, = run_doctor(m)
check(severity_of(doc, 'timezone-mismatch') == 'warning', 'Time zone mismatch')

# Studio 01 with our three measures, example arguments
def apply_all(model, retrofit_extra = {}, window_extra = {})
  retrofit_args = SETTINGS[0].dup
  window_args = SETTINGS[1].dup
  check(apply_measure(PersianSunspaceRetrofit.new, model, retrofit_args.merge(retrofit_extra)), 'retrofit failed')
  check(apply_measure(GreenhouseWindowControl.new, model, window_args.merge(window_extra)), 'window failed')
end

m = studio
apply_all(m)
ok, doc, = run_doctor(m)
check(ok, 'Studio 01 + measures: run failed')
check_clean(doc, 'Studio 01 + measures')
check(ids(doc).include?('vent-ok') && ids(doc).include?('shade-ok') && ids(doc).include?('mass-summary'), 'Toolkit objects not recognised')

m = studio
apply_all(m, { 'shade_control' => 'automatic', 'winter_exchange' => true }, { 'keep_heat_for_room' => true })
ok, doc, = run_doctor(m)
check(ok, 'Studio 01 + automatic measures: run failed')
check_clean(doc, 'Studio 01 + automatic measures')
check(ids(doc).include?('ems-ok') && ids(doc).include?('exchange-ok'), 'ems-ok or exchange-ok missing')

# the same arguments carried by workflow steps
retrofit_args = SETTINGS[0].merge('shade_control' => 'automatic', 'winter_exchange' => true)
steps = [['persian_sunspace_retrofit', retrofit_args],
         ['greenhouse_window_control', SETTINGS[1].merge('keep_heat_for_room' => true)],
         ['greenhouse_performance_report', SETTINGS[2]]]
ok, doc, = run_doctor(m, steps: steps)
check(ok, 'Workflow steps: run failed')
check_clean(doc, 'Workflow steps')
check(ids(doc).include?('args-ok'), 'args-ok missing')
ok, doc, = run_doctor(studio, steps: steps)
check_clean(doc, 'Workflow steps on the unmodified model')

# step arguments that do not match the model
bad = [['persian_sunspace_retrofit', { 'sunspace_zone' => 'Nowhere', 'seasonal_shade' => true }],
       ['greenhouse_window_control', { 'window' => 'South Glass' }],
       ['greenhouse_performance_report', { 'focus_zone' => 'Ghost', 'room_zone' => 'None' }]]
_, doc, = run_doctor(studio, steps: bad)
check(severity_of(doc, 'arg-zone-missing') == 'error', 'arg-zone-missing')
# South Glass is a fixed window: Summer Window can open through it, so it is no longer an argument error
check(!ids(doc).include?('arg-window-not-operable') && !ids(doc).include?('arg-window-missing'), 'a fixed window was flagged as a Summer Window argument')
check(severity_of(doc, 'arg-report-zone-missing') == 'warning', 'arg-report-zone-missing')
m = studio
m.getSubSurfaces.each { |s| s.setSubSurfaceType('OperableWindow') }
_, doc, = run_doctor(m, steps: [['persian_sunspace_retrofit', { 'sunspace_zone' => 'Sunspace', 'seasonal_shade' => true }]])
check(severity_of(doc, 'arg-no-fixed-glass') == 'error', 'arg-no-fixed-glass')
_, doc, = run_doctor(studio, steps: [['persian_sunspace_retrofit', { 'sunspace_zone' => 'Sunspace', 'winter_exchange' => true, 'exchange_zone' => 'Missing room' }]])
check(severity_of(doc, 'arg-exchange-zone') == 'error', 'arg-exchange-zone')

# ---------------------------------------------------------------- problem model
def box(model, x, name, size = 4.0)
  pts = OpenStudio::Point3dVector.new
  [[x, 0], [x, size], [x + size, size], [x + size, 0]].each { |a, b| pts << OpenStudio::Point3d.new(a, b, 0) }
  space = OpenStudio::Model::Space.fromFloorPrint(pts, 3, model).get
  space.setName(name + ' space')
  zone = OpenStudio::Model::ThermalZone.new(model)
  zone.setName(name)
  space.setThermalZone(zone)
  zone
end

def problem_model
  m = OpenStudio::Model::Model.new
  m.getSimulationControl.setSolarDistribution('FullInteriorAndExterior')
  pts = OpenStudio::Point3dVector.new
  [[0, 0], [0, 10], [5, 10], [5, 5], [10, 5], [10, 0]].each { |a, b| pts << OpenStudio::Point3d.new(a, b, 0) }
  space = OpenStudio::Model::Space.fromFloorPrint(pts, 3, m).get
  space.setName('Greenhouse space')
  gh = OpenStudio::Model::ThermalZone.new(m)
  gh.setName('Greenhouse')
  space.setThermalZone(gh)
  space.surfaces.select { |s| s.surfaceType == 'Floor' }.each { |f| f.setOutsideBoundaryCondition('Adiabatic') }
  space.surfaces.select { |s| s.surfaceType == 'Wall' }.each { |w| w.setWindowToWallRatio(0.4) }
  gh.setThermostatSetpointDualSetpoint(OpenStudio::Model::ThermostatSetpointDualSetpoint.new(m))
  film = OpenStudio::Model::SimpleGlazing.new(m)
  film.setName('PE film glazing')
  film.setUFactor(6.8)
  cons = OpenStudio::Model::Construction.new(m)
  cons.setName('PE film')
  cons.insertLayer(0, film)
  m.getSubSurfaces.each { |s| s.setConstruction(cons) }
  window = m.getSubSurfaces.sort_by(&:nameString).first
  window.setSubSurfaceType('OperableWindow')
  infil = OpenStudio::Model::SpaceInfiltrationDesignFlowRate.new(m)
  infil.setAirChangesperHour(25.0)
  infil.setSpace(space)
  shade = OpenStudio::Model::Shade.new(m)
  control = OpenStudio::Model::ShadingControl.new(shade)
  control.setName('Persian Toolkit Seasonal Exterior Shade')
  control.addSubSurface(window)
  plain = box(m, 30, 'Plain Room')
  far = box(m, 60, 'Far Room')
  vent = OpenStudio::Model::ZoneVentilationWindandStackOpenArea.new(m)
  vent.setName('Greenhouse Lab Natural Ventilation Plain Room')
  vent.setOpeningArea(1.0)
  vent.addToThermalZone(plain)
  [['Warm Air To Room', far, gh], ['Cool Air Return', gh, far]].each do |suffix, receiving, source|
    x = OpenStudio::Model::ZoneMixing.new(receiving)
    x.setName('Persian Toolkit Winter Exchange Greenhouse ' + suffix)
    x.setSourceZone(source)
    x.setDesignFlowRate(0.1)
  end
  one = OpenStudio::Model::ZoneMixing.new(far)
  one.setName('Persian Toolkit Winter Exchange Plain Room Warm Air To Room')
  one.setSourceZone(plain)
  one.setDesignFlowRate(0.1)
  sensor = OpenStudio::Model::EnergyManagementSystemSensor.new(m, 'Zone Mean Air Temperature')
  sensor.setName('PTK_AutoShade_Tsun')
  sensor.setKeyName('Zone that no longer exists')
  m
end

problem_steps = [['greenhouse_window_control', { 'window' => 'No such window' }]]
expected = {
  'weather-missing' => 'error', 'nonconvex-zone' => 'warning', 'floor-adiabatic' => 'warning',
  'sunspace-conditioned' => 'warning', 'simple-glazing-ir' => 'warning', 'infiltration-ach-extreme' => 'error',
  'shade-on-operable' => 'warning', 'vent-no-window' => 'warning', 'exchange-not-adjacent' => 'warning',
  'exchange-one-way' => 'warning', 'ems-sensor-key' => 'error', 'ems-autoshade-incomplete' => 'error',
  'ems-orphans' => 'warning', 'arg-window-missing' => 'error', 'nonconvex-surface' => 'info'
}
pm = problem_model
ok, doc, runner, = run_doctor(pm, epw: nil, steps: problem_steps)
check(ok, 'Problem model: run must return true by default')
expected.each { |id, sev| check(severity_of(doc, id) == sev, "Problem model: expected #{id} as #{sev}, got #{severity_of(doc, id).inspect} in #{ids(doc).join(', ')}") }
check(doc['sunspace_zone'] == 'Greenhouse', "Problem model: zone #{doc['sunspace_zone']}")
check(runner.result.errors.empty?, 'Problem model: errors must be reported as warnings by default')
check(runner.result.warnings.any? { |w| w.logMessage.start_with?('ERROR: [weather-missing]') }, 'ERROR: prefix missing')
check(doc['findings'].map { |f| %w[error warning info].index(f['severity']) } == doc['findings'].map { |f| %w[error warning info].index(f['severity']) }.sort, 'Findings are not sorted by severity')
check(doc['counts']['error'] == doc['findings'].count { |f| f['severity'] == 'error' }, 'Problem model: error count')

ok, doc, runner, = run_doctor(pm, { 'stop_on_errors' => true }, epw: nil, steps: problem_steps)
check(!ok, 'stop_on_errors must make the run fail')
check(!runner.result.errors.empty? && runner.result.errors.any? { |e| e.logMessage.start_with?('[weather-missing]') }, 'stop_on_errors must use registerError')
check(File.exist?(File.join(ENV.fetch('TMP', Dir.tmpdir), '.')) && !doc['findings'].empty?, 'Reports must still be written')

# expect_free_running off silences the conditioned warning
_, doc, = run_doctor(pm, { 'expect_free_running' => false }, epw: nil, steps: problem_steps)
check(!ids(doc).include?('sunspace-conditioned'), 'expect_free_running=false still warned')

# a weather path that does not exist
_, doc, = run_doctor(studio, epw: File.join(TMP, 'missing.epw'))
check(severity_of(doc, 'weather-not-found') == 'error', 'weather-not-found')

# ground temperature
m = studio
m.siteGroundTemperatureBuildingSurface.get.remove
_, doc, = run_doctor(m)
check(severity_of(doc, 'ground-temperature-default') == 'warning', 'ground-temperature-default')

# infiltration with the common standards coefficients (A=0, B=0, C=0.224, D=0)
m = studio
objs = m.getSpaceInfiltrationDesignFlowRates.to_a
check(!objs.empty?, 'Studio 01 has no infiltration objects')
objs.each do |o|
  o.setConstantTermCoefficient(0.0); o.setTemperatureTermCoefficient(0.0)
  o.setVelocityTermCoefficient(0.224); o.setVelocitySquaredTermCoefficient(0.0)
end
_, doc, = run_doctor(m)
check(!ids(doc).include?('infiltration-none'), 'Standards-form infiltration gave infiltration-none')
check_clean(doc, 'Studio 01 with 0.224 wind-term infiltration')
# compare the air change rate through an extreme case: scale a single object to a known rate
m3 = OpenStudio::Model::Model.new
m3.getSimulationControl.setSolarDistribution('FullExterior')
z3 = box(m3, 0, 'Greenhouse')
inf = OpenStudio::Model::SpaceInfiltrationDesignFlowRate.new(m3)
inf.setDesignFlowRate(0.1)
inf.setSpace(z3.spaces.first)
inf.setConstantTermCoefficient(0.0); inf.setTemperatureTermCoefficient(0.0)
inf.setVelocityTermCoefficient(0.224); inf.setVelocitySquaredTermCoefficient(0.0)
vol = z3.spaces.first.volume
_, doc, = run_doctor(m3, epw: nil)
check(!ids(doc).include?('infiltration-none'), 'Wind-only infiltration reported as none')
inf.setDesignFlowRate(5.0) # 5 * 0.224 * 2 m3/s over 48 m3 is about 168 ACH
_, doc, = run_doctor(m3, epw: nil)
f = doc['findings'].find { |x| x['id'] == 'infiltration-ach-extreme' }
check(f, 'Large wind-term infiltration not reported')
check((f['details']['ach'] - 5.0 * 0.224 * 2.0 * 3600.0 / vol).abs < 0.01, "Infiltration ACH is #{f['details']['ach']}")
check(f['details']['wind'] == 2.0 && f['details']['delta_k'] == 10.0, 'Reference conditions missing in details')

# convexity: skipped for very large zones
big = OpenStudio::Model::Model.new
big.getSimulationControl.setSolarDistribution('FullInteriorAndExterior')
circle = OpenStudio::Point3dVector.new
410.times { |i| a = -2 * Math::PI * i / 410; circle << OpenStudio::Point3d.new(20 * Math.cos(a), 20 * Math.sin(a), 0) }
bs = OpenStudio::Model::Space.fromFloorPrint(circle, 3, big).get
bz = OpenStudio::Model::ThermalZone.new(big)
bz.setName('Big Round')
bs.setThermalZone(bz)
_, doc, = run_doctor(big, epw: nil)
check(severity_of(doc, 'convexity-skipped') == 'info', "Big zone: convexity-skipped missing in #{ids(doc).join(', ')}")
check(!ids(doc).include?('convexity-ok'), 'Big zone counted in convexity-ok')
check(!ids(doc).include?('check-failed'), 'Big zone: check failed')

# convexity: PixelCounting does not need convex zones
pc = problem_model
pc.getShadowCalculation.setShadingCalculationMethod('PixelCounting')
_, doc, = run_doctor(pc, epw: nil, steps: problem_steps)
check(!ids(doc).include?('nonconvex-zone') && ids(doc).include?('nonconvex-zone-info'), 'PixelCounting still gave nonconvex-zone')

# glazing names: polycarbonate is not a film
pcm = OpenStudio::Model::Model.new
pcz = box(pcm, 0, 'Greenhouse')
pcz.spaces.first.surfaces.select { |s| s.surfaceType == 'Wall' }.each { |w| w.setWindowToWallRatio(0.4) }
pcg = OpenStudio::Model::SimpleGlazing.new(pcm)
pcg.setName('Polycarbonate twin-wall glazing')
pcg.setUFactor(3.0)
pcc = OpenStudio::Model::Construction.new(pcm)
pcc.setName('Polycarbonate twin-wall')
pcc.insertLayer(0, pcg)
pcm.getSubSurfaces.each { |s| s.setConstruction(pcc) }
_, doc, = run_doctor(pcm, epw: nil)
check(severity_of(doc, 'simple-glazing-info') == 'info' && !ids(doc).include?('simple-glazing-ir'), "Polycarbonate was treated as film: #{ids(doc).join(', ')}")

# two sunspaces, each with its own automatic shade and vent guard: complete groups, no finding
two = OpenStudio::Model::Model.new
two_a = box(two, 0, 'Sun A')
two_b = box(two, 10, 'Sun B')
room = box(two, 20, 'Plain Room')
[two_a, two_b].each do |z|
  z.spaces.first.surfaces.select { |s| s.surfaceType == 'Wall' && s.outsideBoundaryCondition == 'Outdoors' }.each { |w| w.setWindowToWallRatio(0.5) }
  PersianRetrofit.apply(two, { 'sunspace_zone' => z.nameString, 'mass' => { 'type' => 'none' },
                               'shade' => { 'mode' => 'seasonal', 'control' => 'automatic', 'replace_existing' => true } })
end
two_vent = GreenhouseWindowControl.new
[two_a, two_b].each do |z|
  w = z.spaces.first.surfaces.flat_map { |f| f.subSurfaces.to_a }.first
  w.setSubSurfaceType('OperableWindow')
  PersianRetrofit.apply(two, { 'sunspace_zone' => z.nameString, 'mass' => { 'type' => 'none' }, 'exchange' => { 'enabled' => true, 'zone' => room.nameString } })
  runner = OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args = OpenStudio::Measure.convertOSArgumentVectorToMap(two_vent.arguments(two))
  { 'window' => w.nameString, 'keep_heat_for_room' => true }.each { |id, v| x = args[id].clone; x.setValue(v); args[id] = x }
  check(two_vent.run(two, runner, args), 'Two zones: window measure failed')
  finish(runner)
end
check(two.getEnergyManagementSystemPrograms.size == 6 && two.getEnergyManagementSystemProgramCallingManagers.size == 6, 'Two zones: expected 2 shades and 2 guards')
_, doc, = run_doctor(two, epw: nil)
check(!ids(doc).include?('ems-autoshade-incomplete') && !ids(doc).include?('ems-ventguard-incomplete') && !ids(doc).include?('ems-orphans'), "Two zones: EMS flagged in #{ids(doc).join(', ')}")
check(ids(doc).include?('ems-ok'), "Two zones: ems-ok missing in #{ids(doc).join(', ')}")
two.getEnergyManagementSystemPrograms.find { |q| q.nameString.end_with?('_Init') }.remove
_, doc, = run_doctor(two, epw: nil)
check(ids(doc).include?('ems-autoshade-incomplete'), 'Two zones: a missing program of one shade was not reported')

# two sunspaces with different shade modes: each automatic group is checked against its own zone's
# windows only, and a temperature-controlled shade in the other zone is not an EMS control-type problem
%w[schedule temperature].each do |other_mode|
  mix = OpenStudio::Model::Model.new
  mix_a = box(mix, 0, 'Sun A')
  mix_b = box(mix, 10, 'Sun B')
  [[mix_a, 'automatic'], [mix_b, other_mode]].each do |z, mode|
    z.spaces.first.surfaces.select { |s| s.surfaceType == 'Wall' && s.outsideBoundaryCondition == 'Outdoors' }.each { |w| w.setWindowToWallRatio(0.5) }
    PersianRetrofit.apply(mix, { 'sunspace_zone' => z.nameString, 'mass' => { 'type' => 'none' },
                                 'shade' => { 'mode' => 'seasonal', 'control' => mode, 'replace_existing' => true } })
  end
  _, doc, = run_doctor(mix, epw: nil)
  check(!ids(doc).include?('ems-autoshade-incomplete') && !ids(doc).include?('ems-autoshade-control-type'),
        "Mixed shade modes (automatic + #{other_mode}): EMS flagged in #{ids(doc).join(', ')}")
  # one window of the automatic zone loses its actuator: still reported, for that zone
  mix.getEnergyManagementSystemActuators.find { |a| a.nameString.end_with?('_Window1') }.remove
  _, doc, = run_doctor(mix, epw: nil)
  miss = doc['findings'].find { |f| f['id'] == 'ems-autoshade-incomplete' }
  check(miss && miss['details']['missing'].include?('zone Sun A'), "Mixed shade modes (automatic + #{other_mode}): a missing actuator was not reported for Sun A: #{miss.inspect}")
  check(miss['fa']['explain'].include?('عملگرها (actuator)') && !miss['fa']['explain'].include?('shaded windows in zone'), "Mixed shade modes: Persian missing list is English: #{miss['fa']['explain']}")
end

# leakage-area infiltration is infiltration: no infiltration-none for the greenhouse zone
leak = OpenStudio::Model::Model.new
leak_z = box(leak, 0, 'Greenhouse')
leak_z.spaces.first.surfaces.select { |s| s.surfaceType == 'Wall' }.each { |w| w.setWindowToWallRatio(0.4) }
ela = OpenStudio::Model::SpaceInfiltrationEffectiveLeakageArea.new(leak)
ela.setSpace(leak_z.spaces.first)
_, doc, = run_doctor(leak, epw: nil)
check(doc['sunspace_zone'] == 'Greenhouse', "Leakage area: zone #{doc['sunspace_zone']}")
check(!ids(doc).include?('infiltration-none') && ids(doc).include?('infiltration-unconverted'),
      "Leakage area: expected infiltration-unconverted without infiltration-none, got #{ids(doc).join(', ')}")
ela.remove
_, doc, = run_doctor(leak, epw: nil)
check(ids(doc).include?('infiltration-none'), "No infiltration at all: infiltration-none missing in #{ids(doc).join(', ')}")

# a check_zone that no longer exists (zone renamed after the argument was set) is a warning, and the
# zone checks fall back to the automatic choice
gone = GreenhouseDoctor.new
gone_args = OpenStudio::Measure.convertOSArgumentVectorToMap(gone.arguments(leak))
x = gone_args['check_zone'].clone
check(x.setValue('Greenhouse'), 'check_zone: cannot set Greenhouse')
gone_args['check_zone'] = x
leak_z.setName('Greenhouse renamed')
gone_runner = OpenStudio::Measure::OSRunner.new(workflow(epw: nil))
gone_dir = Dir.mktmpdir('run', TMP)
Dir.chdir(gone_dir) { gone.run(leak, gone_runner, gone_args) }
finish(gone_runner)
doc = JSON.parse(File.read(File.join(gone_dir, 'doctor.json'), encoding: 'UTF-8'))
check_files(doc, gone_dir)
check(severity_of(doc, 'check-zone-missing') == 'warning', "Missing check_zone: expected check-zone-missing warning, got #{ids(doc).join(', ')}")
check(doc['sunspace_zone'] == 'Greenhouse renamed' && ids(doc).include?('sunspace-selected'), "Missing check_zone: no automatic fallback (#{doc['sunspace_zone'].inspect})")

# a check that crashes is a warning, so a broken check can never look like a clean model
crash = GreenhouseDoctor.new
def crash.check_glazing(_model)
  raise 'simulated failure'
end
crash_runner = OpenStudio::Measure::OSRunner.new(workflow(epw: nil))
crash_dir = Dir.mktmpdir('run', TMP)
crash_args = OpenStudio::Measure.convertOSArgumentVectorToMap(crash.arguments(leak))
Dir.chdir(crash_dir) { crash.run(leak, crash_runner, crash_args) }
finish(crash_runner)
doc = JSON.parse(File.read(File.join(crash_dir, 'doctor.json'), encoding: 'UTF-8'))
failed = doc['findings'].find { |f| f['id'] == 'check-failed' }
check(failed && failed['severity'] == 'warning' && failed['object'] == 'glazing' && doc['counts']['warning'] >= 1,
      "Crashed check: expected a check-failed warning for glazing, got #{failed.inspect}")

# every add() call passes every placeholder its message uses (render raises on a missing one, and
# 18 ids are not produced by any test model, so this is checked on the source)
src = File.read(File.join(ROOT, 'measures', 'greenhouse_doctor', 'measure.rb'), encoding: 'UTF-8')
src.scan(/add\('([a-z0-9-]+)'(.*)$/).each do |id, rest|
  check(CATALOG.key?(id), "add() uses unknown id #{id}")
  needed = (CATALOG[id][:en].values + CATALOG[id][:fa].values).join.scan(/%\{(\w+)\}/).flatten.uniq - ['object']
  given = rest.scan(/(\w+):(?!:)/).flatten
  check((needed - given).empty?, "add('#{id}') does not pass #{needed - given}")
end

# thresholds come from named constants and appear in the messages
_, doc, = run_doctor(problem_model, epw: nil, steps: problem_steps)
extreme = doc['findings'].find { |f| f['id'] == 'infiltration-ach-extreme' }
limit = GreenhouseDoctor::INFILTRATION_ACH_EXTREME.to_i.to_s
check(extreme['en']['explain'].include?("far above #{limit},") && extreme['fa']['explain'].include?("بیشتر از #{limit} "), 'infiltration limit not in the message')

# Persian messages carry Persian details, not English fragments
cond = doc['findings'].find { |f| f['id'] == 'sunspace-conditioned' }
tokens = cond['details']['reasons'].split(', ')
check(!tokens.empty? && tokens.all? { |x| cond['fa']['explain'].include?(GreenhouseDoctor::REASONS_FA.fetch(x)) }, "sunspace-conditioned fa reasons: #{cond['fa']['explain']}")
check(cond['en']['explain'].include?(cond['details']['reasons']), 'sunspace-conditioned en reasons')

# a workflow step the OSW skips (__SKIP__) is not checked
_, doc, = run_doctor(problem_model, epw: nil, steps: [['greenhouse_window_control', { 'window' => 'No such window', '__SKIP__' => true }]])
check(!ids(doc).include?('arg-window-missing'), "A skipped step was checked: #{ids(doc).join(', ')}")

# Summer Window on fixed glazing or a whole zone is valid: no argument error, and the vent counts every
# exterior window of the zone
fx = OpenStudio::Model::Model.new
fx_z = box(fx, 0, 'Greenhouse')
fx_z.spaces.first.surfaces.select { |f| f.surfaceType == 'Wall' }.each { |w| w.setWindowToWallRatio(0.4) }
check(fx.getSubSurfaces.all? { |q| q.subSurfaceType == 'FixedWindow' }, 'fixed-window model has operable windows')
check(apply_measure(GreenhouseWindowControl.new, fx, { 'window' => 'All windows in Greenhouse', 'fraction' => 0.2 }), 'Summer Window on a whole zone of fixed windows failed')
fixed_name = fx.getSubSurfaces.first.nameString
[[fixed_name, 'a fixed window'], ['All windows in Greenhouse', 'a whole zone']].each do |value, what|
  _, doc, = run_doctor(fx, epw: nil, steps: [['greenhouse_window_control', { 'window' => value }]])
  check(!ids(doc).include?('arg-window-missing') && !ids(doc).include?('arg-window-not-operable'), "Summer Window on #{what} flagged: #{ids(doc).join(', ')}")
  check(ids(doc).include?('vent-ok') && !ids(doc).include?('vent-no-window'), "Vent on #{what}: #{ids(doc).join(', ')}")
end
_, doc, = run_doctor(fx, epw: nil, steps: [['greenhouse_window_control', { 'window' => 'All windows in Nowhere' }]])
check(ids(doc).include?('arg-window-missing'), "A zone choice for a missing zone was not flagged: #{ids(doc).join(', ')}")
box(fx, 10, 'Shed')
_, doc, = run_doctor(fx, epw: nil, steps: [['greenhouse_window_control', { 'window' => 'All windows in Shed' }]])
check(severity_of(doc, 'arg-window-not-operable') == 'error', "A zone without exterior windows was not flagged: #{ids(doc).join(', ')}")

puts 'PASS: Greenhouse Lab Model Doctor (catalog, arguments, clean Studio 01 with and without measures and workflow steps, problem model, stop_on_errors, model unchanged, doctor.json, report.html)'
