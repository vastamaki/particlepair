require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ParticlePair'
  s.version        = package['version']
  s.summary        = 'A ball of glowing dust that carries a hidden 64-bit id, and its reader'
  s.description    = package['description']
  s.license        = { :type => package['license'], :file => '../LICENSE' }
  s.author         = 'Viljami Vastamäki'
  s.homepage       = 'https://github.com/vastamaki/particlepair'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'Accelerate', 'AVFoundation', 'Metal', 'QuartzCore'
  s.source_files   = 'ParticlePairModule.swift', '{Reader,Renderer,Scanner}/**/*.swift'
  # the reader has to keep up with the camera in debug builds too
  s.pod_target_xcconfig = {
    'SWIFT_OPTIMIZATION_LEVEL' => '-O',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
