Pod::Spec.new do |s|
  s.name = 'SystemVolume'
  s.version = '0.1.0'
  s.summary = "The device's media volume for the player's slide (MPVolumeView's slider)"
  s.license = 'MIT'
  s.author = 'tuo'
  s.homepage = 'https://example.invalid'
  s.source = { path: '.' }
  s.swift_version = '5.9'
  s.static_framework = true
  # iPhone and iPad only: tvOS has no MPVolumeView, and Apple TV builds do not link this (apps/native/app.config.ts).
  s.ios.deployment_target = '16.4'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
