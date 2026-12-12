# Build the template models (OSM). Run with the OpenStudio 3.10 CLI so the files
# open in OpenStudio Application 1.10 and later:
#   openstudio templates/tools/build_models.rb JOBS.json
# JOBS.json is written by build_templates.py: a list of
#   {"slug", "osm" (output path), "name", "geometry" (Greenhouse Geometry arguments)}
# or, for the Studio 01 template, {"slug", "osm", "studio" (path of site/Studio-01.osm)}.
require 'json'
require 'tmpdir'
require_relative '../../measures/greenhouse_geometry/measure'

# Hourly air change rates, so the results show infiltration and window ventilation
# in air changes per hour beside the Performance Report's own requests.
OUTPUTS = ['Zone Infiltration Current Density Air Change Rate', 'Zone Ventilation Current Density Air Change Rate']

def apply_measure(measure, model, values)
  runner = OpenStudio::Measure::OSRunner.new(OpenStudio::WorkflowJSON.new)
  args = OpenStudio::Measure.convertOSArgumentVectorToMap(measure.arguments(model))
  values.each do |id, v|
    raise "Unknown argument #{id}" unless args[id]
    x = args[id].clone
    raise "Cannot set #{id} = #{v}" unless x.setValue(v)
    args[id] = x
  end
  ok = measure.run(model, runner, args)
  result = runner.result
  runner.reset # restores std::cout and std::cerr, which the run captured (see tests/template_measures.rb)
  raise "Geometry failed: #{result.errors.map(&:logMessage).join('; ')}" unless ok
  result.warnings.each { |w| warn "  warning: #{w.logMessage}" }
end

# Studio-01.osm is saved by SDK 3.11. Its only 3.11 additions are two trailing
# OS:Sizing:Zone fields, which SDK 3.10 drops on load; everything else is unchanged.
def studio_model(path)
  text = File.read(path, encoding: 'utf-8').sub(/^(\s*)3\.11\.0;(\s*!- Version Identifier)/, '\13.10.0;\2')
  Dir.mktmpdir do |dir|
    tmp = File.join(dir, 'studio.osm')
    File.write(tmp, text)
    model = OpenStudio::OSVersion::VersionTranslator.new.loadModel(tmp)
    raise 'Cannot load Studio 01' if model.empty?
    model.get
  end
end

def geometry_model(job)
  model = OpenStudio::Model::Model.new
  apply_measure(GreenhouseLabGeometry.new, model, job['geometry'])
  model.getBuilding.setName(job['name'])
  model.getTimestep.setNumberOfTimestepsPerHour(6)
  sim = model.getSimulationControl
  sim.setRunSimulationforSizingPeriods(false)
  sim.setRunSimulationforWeatherFileRunPeriods(true)
  period = model.getRunPeriod
  period.setName('Full year')
  period.setBeginMonth(1); period.setBeginDayOfMonth(1)
  period.setEndMonth(12); period.setEndDayOfMonth(31)
  model
end

jobs = JSON.parse(File.read(ARGV.fetch(0), encoding: 'utf-8'))
jobs.each do |job|
  model = job['studio'] ? studio_model(job['studio']) : geometry_model(job)
  OUTPUTS.each do |name|
    next if model.getOutputVariables.any? { |v| v.variableName == name && v.keyValue == '*' }
    v = OpenStudio::Model::OutputVariable.new(name, model)
    v.setReportingFrequency('Hourly')
  end
  raise "Cannot save #{job['osm']}" unless model.save(OpenStudio::Path.new(job['osm']), true)
  puts "built #{job['slug']}: #{model.getThermalZones.size} zones, #{model.getSurfaces.size} surfaces, #{model.getSubSurfaces.size} windows"
end
