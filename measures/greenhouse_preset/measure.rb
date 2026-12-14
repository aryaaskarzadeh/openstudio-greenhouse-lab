require 'json'
require_relative 'resources/greenhouse_presets'

# Applies a glazing cover, crop setpoints, an infiltration class and an optional night energy screen
# to greenhouse geometry that already exists in the model.
class GreenhouseLabPreset < OpenStudio::Measure::ModelMeasure
  ALL_ZONES = '*All zones*'.freeze

  def name
    'Greenhouse Lab - Greenhouse Preset'
  end

  def description
    'Applies a glazing cover, crop temperature setpoints, an infiltration class and an optional night energy screen to the greenhouse zones of your own model.'
  end

  def modeler_description
    'Covers replace the construction of exterior glazing subsurfaces (all glazing or roof glazing only) with a spectral-average StandardGlazing layer stack from the shared data file. Infiltration replaces the space-level SpaceInfiltrationDesignFlowRate objects with one constant air-change object per space. Crop setpoints build a day/night heating ScheduleRuleset and either keep the existing HVAC (updating its dual setpoint thermostat only), remove HVAC and thermostat (free running) or add one ideal-loads system per zone (heating only, with zero cooling capacity, or heating and cooling). The night screen is an interior Shade with one OnIfScheduleAllows ShadingControl per zone on its non-operable roof windows. Everything created is named with the prefix "Greenhouse Lab " so repeated runs replace instead of duplicating. The solar distribution can be set to FullInteriorAndExterior when every zone is convex and no air boundary is used, otherwise FullExterior. The change is first tried on a clone of the model so invalid input leaves the model untouched.'
  end

  OUTPUTS = [
    ['cover_windows', :double, 'Windows with the new cover', nil,
     'Glazing subsurfaces that got the chosen cover. Only when cover is not keep.'],
    ['infiltration_spaces', :double, 'Spaces with the new infiltration', nil,
     'Spaces whose infiltration was replaced. Only when infiltration is not keep.'],
    ['thermostats', :double, 'Thermostats set', nil,
     'Zones whose dual setpoint thermostat was created or updated.'],
    ['ideal_loads', :double, 'Ideal-loads systems', nil,
     'Ideal-loads systems added for the ideal hvac modes.'],
    ['screen_windows', :double, 'Screened roof windows', nil,
     'Roof windows that got the night screen. Only when screen is not keep.'],
    ['solar_distribution', :string, 'Solar distribution', nil,
     'EnergyPlus solar distribution set for the building. Only when solar_distribution is auto.']
  ].freeze

  # Values this measure registers with runner.registerValue. OpenStudio copies them into the
  # <outputs> of measure.xml (openstudio measure -u), so PAT and analysis tools can find them.
  def outputs
    result = OpenStudio::Measure::OSOutputVector.new
    OUTPUTS.each do |id, type, label, units, text|
      o = case type
          when :integer then OpenStudio::Measure::OSOutput.makeIntegerOutput(id)
          when :string then OpenStudio::Measure::OSOutput.makeStringOutput(id)
          else OpenStudio::Measure::OSOutput.makeDoubleOutput(id)
          end
      o.setDisplayName(label)
      o.setShortName(id)
      o.setDescription(text)
      o.setUnits(units) if units
      result << o
    end
    result
  end

  def arguments(model)
    lib = GreenhouseLabPresets
    args = OpenStudio::Measure::OSArgumentVector.new
    help = {}

    add_choice = lambda do |id, label, choices, default, text, model_dependent = false|
      vector = OpenStudio::StringVector.new
      choices.each { |c| vector << c }
      arg = OpenStudio::Measure::OSArgument.makeChoiceArgument(id, vector, true, model_dependent)
      arg.setDisplayName(label)
      arg.setDefaultValue(default)
      help[id] = text
      args << arg
    end

    zones = [ALL_ZONES] + model.getThermalZones.map(&:nameString).sort
    add_choice.call('zone', 'Thermal zone', zones, ALL_ZONES, 'Zone to change, or all thermal zones of the model.', true)
    add_choice.call('cover', 'Glazing cover', ['keep'] + lib.ids('covers'), 'keep', 'Replaces the construction of exterior glazing with the chosen cover material. keep leaves the current glazing unchanged.')
    add_choice.call('cover_scope', 'Cover scope', GreenhouseLabPresets::COVER_SCOPES, 'all_glazing', 'all_glazing changes every exterior window, skylight and glass door of the zone. roof_only changes only glazing on roof surfaces.')
    add_choice.call('crop', 'Crop', %w[keep none] + lib.ids('crops'), 'keep', 'Crop whose temperature setpoints are used. keep changes no setpoints. none is allowed only with hvac keep or free_running.')
    add_choice.call('hvac', 'Heating and cooling', GreenhouseLabPresets::HVAC_MODES, 'keep', 'keep leaves the HVAC and only updates an existing thermostat. free_running removes the thermostat and ideal-loads systems. ideal_heating adds ideal-loads heating only. ideal_heating_cooling adds ideal-loads heating and cooling. The ideal modes need a crop.')

    [['day_start_hour', 'Day starts at hour (0-23)', 6, 'First hour of the day setpoint and of the open screen, 0 to 23. Before this hour the night setpoint applies and the screen may close.'],
     ['day_end_hour', 'Day ends at hour (1-24)', 18, 'Hour at which the day ends, 1 to 24. It must be later than the start hour.']].each do |id, label, default, text|
      arg = OpenStudio::Measure::OSArgument.makeIntegerArgument(id, true)
      arg.setDisplayName(label)
      arg.setDefaultValue(default)
      help[id] = text
      args << arg
    end

    add_choice.call('infiltration', 'Infiltration class', ['keep'] + lib.ids('infiltration'), 'keep', 'Replaces space infiltration with a constant air-change rate for the chosen building condition. keep leaves infiltration unchanged.')
    add_choice.call('screen', 'Night energy screen', %w[keep none] + lib.ids('screens'), 'keep', 'Interior night screen on the non-operable roof windows. none removes the screens made by this toolkit. keep leaves them unchanged.')
    add_choice.call('solar_distribution', 'Solar distribution', %w[keep auto], 'auto', 'auto sets FullInteriorAndExterior when every zone is convex and no air boundary is used, and FullExterior otherwise. keep does not touch the setting.')

    described = OpenStudio::Measure::OSArgumentVector.new
    args.each do |arg|
      arg.setDescription(help.fetch(arg.name))
      described << arg
    end
    described
  end

  def read_options(runner, args)
    opts = {}
    %w[zone cover cover_scope crop hvac infiltration screen solar_distribution].each { |k| opts[k] = runner.getStringArgumentValue(k, args) }
    %w[day_start_hour day_end_hour].each { |k| opts[k] = runner.getIntegerArgumentValue(k, args) }
    opts
  end

  def select_zones(model, opts)
    all = model.getThermalZones.to_a
    raise ArgumentError, 'The model has no thermal zones.' if all.empty?
    return all if opts['zone'] == ALL_ZONES
    found = all.select { |z| z.nameString == opts['zone'] }
    raise ArgumentError, "Thermal zone '#{opts['zone']}' was not found." if found.empty?
    found
  end

  def validate(opts)
    GreenhouseLabPresets.check_hours(opts['day_start_hour'], opts['day_end_hour'])
    raise ArgumentError, 'Choose a crop to set heating (crop keep cannot be used with an ideal hvac mode).' if opts['crop'] == 'keep' && opts['hvac'].start_with?('ideal')
    raise ArgumentError, 'Crop none is only valid with hvac keep or free_running.' if opts['crop'] == 'none' && opts['hvac'].start_with?('ideal')
  end

  # Applies everything to `model` and returns a summary hash. Raises ArgumentError on bad input.
  def apply(model, opts, log = nil)
    lib = GreenhouseLabPresets
    zones = select_zones(model, opts)
    summary = { 'zones' => zones.map(&:nameString) }
    unless opts['cover'] == 'keep'
      summary['cover'] = opts['cover']
      summary['cover_windows'] = lib.apply_cover(model, zones, opts['cover'], opts['cover_scope'])
      log&.call("Cover #{opts['cover']} applied to #{summary['cover_windows']} windows (#{opts['cover_scope']}).")
    end
    unless opts['infiltration'] == 'keep'
      r = lib.apply_infiltration(model, zones, opts['infiltration'])
      summary['infiltration'] = opts['infiltration']
      summary['infiltration_ach'] = r[:ach]
      summary['infiltration_spaces'] = r[:count]
      (summary['warnings'] ||= []).concat(r[:warnings])
      log&.call("Infiltration #{opts['infiltration']} (#{r[:ach]} ACH) set on #{r[:count]} spaces.")
    end
    unless opts['crop'] == 'keep' && opts['hvac'] == 'keep'
      crop = opts['crop'] == 'keep' ? 'none' : opts['crop']
      r = lib.apply_crop(model, zones, crop, opts['hvac'], opts['day_start_hour'], opts['day_end_hour'])
      summary['crop'] = crop
      summary['hvac'] = opts['hvac']
      summary['thermostats'] = r[:thermostats]
      summary['ideal_loads'] = r[:ideal_loads]
      (summary['warnings'] ||= []).concat(r[:warnings])
      log&.call("Crop #{crop}, hvac #{opts['hvac']}: #{r[:thermostats]} thermostats, #{r[:ideal_loads]} ideal-loads systems.")
    end
    unless opts['screen'] == 'keep'
      summary['screen'] = opts['screen']
      summary['screen_windows'] = lib.apply_screen(model, zones, opts['screen'], opts['day_start_hour'], opts['day_end_hour'])
      log&.call("Screen #{opts['screen']}: #{summary['screen_windows']} roof windows covered.")
    end
    if opts['solar_distribution'] == 'auto'
      summary['solar_distribution'] = lib.set_solar_distribution(model)
      log&.call("Solar distribution set to #{summary['solar_distribution']}.")
    end
    summary
  end

  def run(model, runner, user_arguments)
    super(model, runner, user_arguments)
    return false unless runner.validateUserArguments(arguments(model), user_arguments)
    begin
      opts = read_options(runner, user_arguments)
      validate(opts)
      apply(model.clone.to_Model, opts) # dry run: any error leaves the real model untouched
      summary = apply(model, opts, ->(msg) { runner.registerInfo(msg) })
      (summary['warnings'] || []).each { |w| runner.registerWarning(w) }
      %w[cover_windows infiltration_spaces thermostats ideal_loads screen_windows].each do |k|
        runner.registerValue(k, summary[k].to_f) if summary.key?(k)
      end
      runner.registerValue('solar_distribution', summary['solar_distribution']) if summary.key?('solar_distribution')
      runner.registerFinalCondition(JSON.generate(summary))
      true
    rescue ArgumentError => e
      runner.registerError(e.message)
      false
    rescue StandardError => e
      runner.registerError("#{e.class}: #{e.message}")
      false
    end
  end
end

GreenhouseLabPreset.new.registerWithApplication
