import AVFoundation
import Capacitor

@objc(VoiceIntroRecorderPlugin)
public final class VoiceIntroRecorderPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "VoiceIntroRecorderPlugin"
    public let jsName = "VoiceIntroRecorder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    private var sessionId: String?
    private var recorder: AVAudioRecorder?
    private var file: URL?
    private var audioSessionActive = false
    private var priorAudioSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?

    @objc public func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id"), self.sessionId == nil else {
                call.reject("A recording is already active", "recording")
                return
            }
            self.sessionId = id
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                DispatchQueue.main.async {
                    guard self.sessionId == id else {
                        call.reject("Recording cancelled", "recording")
                        return
                    }
                    guard granted else {
                        self.reset()
                        call.reject("Microphone permission denied", "microphone")
                        return
                    }
                    do {
                        let session = AVAudioSession.sharedInstance()
                        self.priorAudioSession = (session.category, session.mode, session.categoryOptions)
                        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
                        try session.setActive(true)
                        self.audioSessionActive = true
                        let url = FileManager.default.temporaryDirectory
                            .appendingPathComponent(UUID().uuidString).appendingPathExtension("m4a")
                        self.file = url
                        let settings: [String: Any] = [
                            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                            AVSampleRateKey: 44100,
                            AVNumberOfChannelsKey: 1,
                            AVEncoderBitRateKey: 64000
                        ]
                        let recorder = try AVAudioRecorder(url: url, settings: settings)
                        guard recorder.record(forDuration: 15) else {
                            self.reset()
                            call.reject("Recording could not start", "recording")
                            return
                        }
                        self.recorder = recorder
                        call.resolve()
                    } catch {
                        self.reset()
                        call.reject("Recording could not start", "recording")
                    }
                }
            }
        }
    }

    @objc public func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id"), self.sessionId == id,
                  let recorder = self.recorder, let url = self.file else {
                call.reject("No active recording", "recording")
                return
            }
            recorder.stop()
            let clip = try? Data(contentsOf: url)
            self.reset()
            guard let clip = clip, !clip.isEmpty else {
                call.reject("Recording is empty", "empty")
                return
            }
            call.resolve(["base64": clip.base64EncodedString()])
        }
    }

    @objc public func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let id = call.getString("id"), self.sessionId == id { self.reset() }
            call.resolve()
        }
    }

    private func reset() {
        recorder?.stop()
        recorder = nil
        if let file = file { try? FileManager.default.removeItem(at: file) }
        file = nil
        sessionId = nil
        let session = AVAudioSession.sharedInstance()
        if audioSessionActive {
            try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            audioSessionActive = false
        }
        if let (category, mode, options) = priorAudioSession {
            try? session.setCategory(category, mode: mode, options: options)
            priorAudioSession = nil
        }
    }
}
