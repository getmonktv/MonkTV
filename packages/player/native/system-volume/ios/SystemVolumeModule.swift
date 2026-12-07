import AVFoundation
import ExpoModulesCore
import MediaPlayer

// The device's media volume (the one its buttons set), for the player's slide. iOS lets an app set it only through
// MPVolumeView's slider; while that view is in a window, iOS shows no volume indicator of its own (also for the
// buttons), so it is there only while JavaScript watches the level, and the app draws it. The audio session is mpv's:
// this module never changes its category.
public class SystemVolumeModule: Module {
  private var view: MPVolumeView?
  private var observation: NSKeyValueObservation?

  public func definition() -> ModuleDefinition {
    Name("SystemVolume")
    Events("change")

    Function("get") { Double(AVAudioSession.sharedInstance().outputVolume) }

    Function("set") { (level: Double) in
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        let fresh = self.view == nil
        _ = self.attach()
        // A volume view just put in a window builds its slider on the next layout: set it on the next turn then.
        if fresh {
          DispatchQueue.main.async { [weak self] in self?.apply(Float(level)) }
        } else {
          self.apply(Float(level))
        }
      }
    }

    OnStartObserving("change") {
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        _ = self.attach()
        self.observation = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.new]) { [weak self] s, c in
          self?.sendEvent("change", ["level": Double(c.newValue ?? s.outputVolume)])
        }
      }
    }

    OnStopObserving("change") {
      DispatchQueue.main.async { [weak self] in
        self?.observation = nil
        self?.view?.removeFromSuperview()
        self?.view = nil
      }
    }
  }

  /** The hidden volume view in the key window (made once); its slider sets the device's volume. Main thread only. */
  private func attach() -> UISlider? {
    if view == nil {
      let window = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap { $0.windows }
        .first { $0.isKeyWindow }
      guard let window else { return nil }
      // Off screen and nearly transparent: hidden or at alpha 0, iOS would show its own indicator again.
      let v = MPVolumeView(frame: CGRect(x: -2000, y: -2000, width: 1, height: 1))
      v.alpha = 0.01
      v.isUserInteractionEnabled = false
      v.accessibilityElementsHidden = true
      window.addSubview(v)
      view = v
    }
    view?.layoutIfNeeded()
    return view.flatMap(Self.slider(in:))
  }

  /** Sets the device's volume through the volume view's slider, as its own drag would (the value alone does not move
   *  the system's level on every iOS version). Main thread only. */
  private func apply(_ level: Float) {
    guard let slider = attach() else { return }
    slider.setValue(max(0, min(1, level)), animated: false)
    slider.sendActions(for: .valueChanged)
    slider.sendActions(for: .touchUpInside)
  }

  /** The volume slider wherever MPVolumeView nests it (a direct subview before iOS 13, deeper since). */
  private static func slider(in view: UIView) -> UISlider? {
    for sub in view.subviews {
      if let s = sub as? UISlider { return s }
      if let s = slider(in: sub) { return s }
    }
    return nil
  }
}
