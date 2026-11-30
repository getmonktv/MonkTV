Pod::Spec.new do |s|
  s.name = 'VlcPlayer'
  s.version = '0.1.0'
  s.summary = 'VLCKit with one HTTP request at a time'
  s.license = 'MIT'
  s.author = 'tuo'
  s.homepage = 'https://example.invalid'
  s.source = { path: '.' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.ios.deployment_target = '16.4'
  s.tvos.deployment_target = '16.4'
  s.dependency 'ExpoModulesCore'
  s.dependency 'VLCKit', '4.0.0a26'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
