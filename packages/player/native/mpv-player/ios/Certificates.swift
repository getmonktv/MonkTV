import Foundation

/// FFmpeg checks no certificate unless it is told to, and cannot read the roots of iOS. These are Mozilla's, from Node
/// (`tls.rootCertificates`; scripts/cacert.mjs writes the file again). Without the file every https request fails.
enum Certificates {
  static let file: String = {
    let here = Bundle(for: MpvPlayerView.self)
    let resources = here.url(forResource: "MpvPlayerResources", withExtension: "bundle").flatMap(Bundle.init(url:))
    return (resources ?? here).path(forResource: "cacert", ofType: "pem") ?? "/missing-cacert.pem"
  }()
}
