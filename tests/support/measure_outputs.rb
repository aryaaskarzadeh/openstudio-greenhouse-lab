require 'set'

# Every value a measure registers with runner.registerValue must be declared in its `outputs`
# method with the same type, and measure.xml must list exactly those outputs (run
# `openstudio measure -u measures/<name>` after changing them). PAT and analysis tools only see
# the outputs in measure.xml. `result` is the runner result of a successful run.
OUTPUTS_CHECKED = Set.new

def check_registered_outputs(measure, result)
  declared = measure.outputs.map { |o| [o.name, o.type.valueName] }.to_h
  arguments = measure.method(:arguments).arity.zero? ? measure.arguments : measure.arguments(OpenStudio::Model::Model.new)
  arg_names = arguments.map(&:name)
  result.stepValues.each do |v|
    next if arg_names.include?(v.name) # the runner also lists the argument values
    want = declared[v.name]
    raise "#{measure.name}: registered value '#{v.name}' is not declared in outputs" unless want
    got = v.variantType.valueName
    raise "#{measure.name}: '#{v.name}' is registered as #{got} but declared as #{want}" unless got == want
  end
  return if OUTPUTS_CHECKED.include?(measure.class)
  OUTPUTS_CHECKED << measure.class
  xml = File.join(File.dirname(measure.method(:run).source_location[0]), 'measure.xml')
  listed = File.read(xml, encoding: 'UTF-8').scan(%r{<output>\s*<name>([^<]+)</name>}).flatten
  unless listed.sort == declared.keys.sort
    raise "#{measure.name}: measure.xml lists outputs #{listed.sort} but the measure declares #{declared.keys.sort}; run openstudio measure -u"
  end
end
