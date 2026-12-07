Pod::Spec.new do |s|
  s.name = 'MpvPlayer'
  s.version = '0.1.0'
  s.summary = 'libmpv (MPVKit, LGPL) with one HTTP request at a time'
  s.license = 'MIT'
  s.author = 'tuo'
  s.homepage = 'https://example.invalid'
  s.source = { path: '.' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.ios.deployment_target = '16.4'
  s.tvos.deployment_target = '16.4'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
  s.resource_bundles = { 'MpvPlayerResources' => ['resources/*.pem'] }
  # React Native's own helper for Swift packages. 'MPVKit' is the LGPL build ('MPVKit-GPL' is the other one).
  spm_dependency(s, url: 'https://github.com/mpvkit/MPVKit.git', requirement: { kind: 'exactVersion', version: '1.0.0' }, products: ['MPVKit'])
  # React Native links the package to this pod only, and a static pod links nothing: the app itself links the parts of the
  # package (its Package.swift 1.0.0: targets _MPVKit and _FFmpeg; not the GPL ones). Check the list at every update.
  # Not MoltenVK: it is a plain static library, which Xcode already puts into this pod's own one.
  parts = %w[
    Libmpv Libuchardet Libbluray Libavcodec Libavdevice Libavfilter Libavformat Libavutil
    Libswresample Libswscale Libssl Libcrypto Libass Libfreetype Libfribidi Libharfbuzz
    Libshaderc_combined lcms2 Libplacebo Libdovi Libunibreak gmp nettle
    hogweed gnutls Libdav1d Libuavs3d
  ]
  system = %w[Accelerate AVKit IOSurface QuartzCore AudioToolbox CoreVideo CoreFoundation CoreMedia Metal VideoToolbox AVFoundation CoreAudio]
  libs = %w[bz2 iconv expat resolv xml2 z c++]
  flags = (parts + system).map { |f| "-framework #{f}" } + libs.map { |l| "-l#{l}" }
  s.user_target_xcconfig = { 'OTHER_LDFLAGS' => "$(inherited) #{flags.join(' ')}" }
end
