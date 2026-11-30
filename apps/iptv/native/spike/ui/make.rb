# Test only: an Xcode project with the touch tests alone (they drive the installed app). ruby make.rb <dir>
require 'xcodeproj'
dir = ARGV[0]
project = Xcodeproj::Project.new(File.join(dir, 'Tap.xcodeproj'))
target = project.new_target(:ui_test_bundle, 'Tap', :ios, '17.0')
target.add_file_references([project.new_file(File.expand_path('TapTests.swift', __dir__))])
target.build_configurations.each do |c|
  c.build_settings.merge!('PRODUCT_BUNDLE_IDENTIFIER' => 'dev.tuo.iptv.tap', 'GENERATE_INFOPLIST_FILE' => 'YES', 'SWIFT_VERSION' => '5.0',
                          'CODE_SIGN_IDENTITY' => '-', 'CODE_SIGN_STYLE' => 'Manual', 'DEVELOPMENT_TEAM' => '', 'TARGETED_DEVICE_FAMILY' => '1,2')
end
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
project.save
scheme.save_as(project.path, 'Tap')
