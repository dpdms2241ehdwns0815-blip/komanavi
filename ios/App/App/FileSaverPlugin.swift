import Foundation
import UIKit
import Photos
import Capacitor

/**
 * iOS parity plugin for FileSaver:
 * - saveFile / saveImageToPhotos: saves images into Apple Photos via PHPhotoLibrary (never faking success on WKWebView).
 * - shareFile (and non-image export): presents native UIActivityViewController for saving to Files or sharing.
 */
@objc(FileSaverPlugin)
public final class FileSaverPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "FileSaverPlugin"
    public let jsName = "FileSaver"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "saveFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveImageToPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFile", returnType: CAPPluginReturnPromise),
    ]

    @objc func saveImageToPhotos(_ call: CAPPluginCall) {
        handleSave(call, forcePhotos: true)
    }

    @objc func saveFile(_ call: CAPPluginCall) {
        handleSave(call, forcePhotos: false)
    }

    @objc func shareFile(_ call: CAPPluginCall) {
        let filename = sanitizeFilename(call.getString("filename") ?? "komanavi-share.bin")
        let title = call.getString("title")
        let text = call.getString("text")

        resolveBytes(from: call) { [weak self] result in
            guard let self else {
                call.reject("Plugin instance released", "UNAVAILABLE")
                return
            }
            switch result {
            case .failure(let error):
                call.reject(error.localizedDescription, "READ_FAILED", error)
            case .success(let payload):
                let finalName = self.ensureExtension(filename: filename, mimeType: payload.mimeType)
                let tempUrl = FileManager.default.temporaryDirectory.appendingPathComponent(finalName)
                do {
                    try payload.data.write(to: tempUrl, options: .atomic)
                } catch {
                    call.reject("Failed to stage temporary file: \(error.localizedDescription)", "WRITE_FAILED", error)
                    return
                }
                self.presentActivitySheet(items: [tempUrl, text].compactMap { $0 }, subject: title) { completed in
                    call.resolve([
                        "shared": completed,
                        "filename": finalName,
                    ])
                }
            }
        }
    }

    private func handleSave(_ call: CAPPluginCall, forcePhotos: Bool) {
        let rawFilename = sanitizeFilename(call.getString("filename") ?? "komanavi-file")
        let explicitMime = call.getString("mimeType")

        resolveBytes(from: call) { [weak self] result in
            guard let self else {
                call.reject("Plugin instance released", "UNAVAILABLE")
                return
            }
            switch result {
            case .failure(let error):
                call.reject(error.localizedDescription, "READ_FAILED", error)
            case .success(let payload):
                let mime = (explicitMime ?? payload.mimeType ?? "").lowercased()
                let finalName = self.ensureExtension(filename: rawFilename, mimeType: mime)
                let shouldSaveToPhotos = forcePhotos || self.isImagePayload(filename: finalName, mimeType: mime, data: payload.data)

                if shouldSaveToPhotos {
                    self.saveImageBytesToPhotos(data: payload.data, filename: finalName) { saveResult in
                        switch saveResult {
                        case .success:
                            call.resolve([
                                "saved": true,
                                "filename": finalName,
                                "displayPath": "写真",
                            ])
                        case .failure(let err):
                            call.reject(err.localizedDescription, "PHOTOS_SAVE_FAILED", err)
                        }
                    }
                    return
                }

                // Non-image files (.ics, .json, .csv, PDFs): stage to temp dir and open native Save-to-Files / Share sheet.
                let tempUrl = FileManager.default.temporaryDirectory.appendingPathComponent(finalName)
                do {
                    try payload.data.write(to: tempUrl, options: .atomic)
                } catch {
                    call.reject("Failed to write file: \(error.localizedDescription)", "WRITE_FAILED", error)
                    return
                }
                self.presentActivitySheet(items: [tempUrl], subject: finalName) { completed in
                    call.resolve([
                        "saved": completed,
                        "filename": finalName,
                        "displayPath": "ファイル",
                    ])
                }
            }
        }
    }

    private func saveImageBytesToPhotos(data: Data, filename: String, completion: @escaping (Result<Void, Error>) -> Void) {
        requestPhotosAddPermission { granted in
            guard granted else {
                completion(.failure(NSError(
                    domain: "FileSaverPlugin",
                    code: 403,
                    userInfo: [NSLocalizedDescriptionKey: "写真ライブラリへの保存権限が許可されていません"]
                )))
                return
            }

            let writeAttempt: (Data, String, @escaping (Result<Void, Error>) -> Void) -> Void = { bytes, fname, done in
                PHPhotoLibrary.shared().performChanges({
                    let request = PHAssetCreationRequest.forAsset()
                    let options = PHAssetResourceCreationOptions()
                    options.originalFilename = fname
                    request.addResource(with: .photo, data: bytes, options: options)
                }) { success, error in
                    if success {
                        done(.success(()))
                    } else {
                        done(.failure(error ?? NSError(
                            domain: "FileSaverPlugin",
                            code: 500,
                            userInfo: [NSLocalizedDescriptionKey: "写真の保存に失敗しました"]
                        )))
                    }
                }
            }

            writeAttempt(data, filename) { firstResult in
                switch firstResult {
                case .success:
                    completion(.success(()))
                case .failure(let firstError):
                    // Fallback: re-encode WebP/HEIC via UIImage -> PNG/JPEG if Photos rejected raw container bytes.
                    if let image = UIImage(data: data), let fallbackData = image.jpegData(compressionQuality: 0.94) ?? image.pngData() {
                        let fallbackName = (filename as NSString).deletingPathExtension + ".jpg"
                        writeAttempt(fallbackData, fallbackName, completion)
                    } else {
                        completion(.failure(firstError))
                    }
                }
            }
        }
    }

    private func requestPhotosAddPermission(completion: @escaping (Bool) -> Void) {
        if #available(iOS 14, *) {
            let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
            if status == .authorized || status == .limited {
                completion(true)
                return
            }
            if status == .denied || status == .restricted {
                completion(false)
                return
            }
            PHPhotoLibrary.requestAuthorization(for: .addOnly) { next in
                completion(next == .authorized || next == .limited)
            }
        } else {
            let status = PHPhotoLibrary.authorizationStatus()
            if status == .authorized {
                completion(true)
                return
            }
            if status == .denied || status == .restricted {
                completion(false)
                return
            }
            PHPhotoLibrary.requestAuthorization { next in
                completion(next == .authorized)
            }
        }
    }

    private func resolveBytes(
        from call: CAPPluginCall,
        completion: @escaping (Result<(data: Data, mimeType: String?), Error>) -> Void
    ) {
        if let utf8Text = call.getString("utf8Text") {
            let data = Data(utf8Text.utf8)
            completion(.success((data, call.getString("mimeType") ?? "text/plain")))
            return
        }

        if let rawDataUrl = call.getString("dataUrlOrBase64"), !rawDataUrl.isEmpty {
            var mime: String? = call.getString("mimeType")
            var b64 = rawDataUrl
            if rawDataUrl.hasPrefix("data:"), let commaIdx = rawDataUrl.firstIndex(of: ",") {
                let meta = String(rawDataUrl[rawDataUrl.index(rawDataUrl.startIndex, offsetBy: 5)..<commaIdx])
                if let semiIdx = meta.firstIndex(of: ";") {
                    let parsedMime = String(meta[..<semiIdx]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !parsedMime.isEmpty { mime = parsedMime }
                }
                b64 = String(rawDataUrl[rawDataUrl.index(after: commaIdx)...])
            }
            guard let decoded = Data(base64Encoded: b64, options: .ignoreUnknownCharacters), !decoded.isEmpty else {
                completion(.failure(NSError(
                    domain: "FileSaverPlugin",
                    code: 400,
                    userInfo: [NSLocalizedDescriptionKey: "画像データのデコードに失敗しました"]
                )))
                return
            }
            completion(.success((decoded, mime)))
            return
        }

        if let remoteUrlStr = call.getString("remoteUrl"),
           let url = URL(string: remoteUrlStr),
           let scheme = url.scheme?.lowercased(),
           (scheme == "https" || scheme == "http") {
            var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
            req.httpMethod = "GET"
            URLSession.shared.dataTask(with: req) { data, response, error in
                if let error = error {
                    completion(.failure(error))
                    return
                }
                guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
                      let data = data, !data.isEmpty else {
                    completion(.failure(NSError(
                        domain: "FileSaverPlugin",
                        code: 502,
                        userInfo: [NSLocalizedDescriptionKey: "メディアの取得に失敗しました"]
                    )))
                    return
                }
                let mime = http.value(forHTTPHeaderField: "Content-Type")?.split(separator: ";").first.map(String.init)
                completion(.success((data, mime)))
            }.resume()
            return
        }

        completion(.failure(NSError(
            domain: "FileSaverPlugin",
            code: 400,
            userInfo: [NSLocalizedDescriptionKey: "保存するデータが指定されていません"]
        )))
    }

    private func presentActivitySheet(items: [Any], subject: String?, completion: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                completion(false)
                return
            }
            let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
            if let subject = subject {
                controller.setValue(subject, forKey: "subject")
            }
            if let popover = controller.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.maxY - 40,
                    width: 1,
                    height: 1
                )
                popover.permittedArrowDirections = []
            }
            controller.completionWithItemsHandler = { _, completed, _, _ in
                completion(completed)
            }
            presenter.present(controller, animated: true)
        }
    }

    private func isImagePayload(filename: String, mimeType: String, data: Data) -> Bool {
        if mimeType.hasPrefix("image/") { return true }
        let lower = filename.lowercased()
        if lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg") || lower.hasSuffix(".png") || lower.hasSuffix(".webp") || lower.hasSuffix(".heic") || lower.hasSuffix(".gif") {
            return true
        }
        return UIImage(data: data) != nil
    }

    private func sanitizeFilename(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "._-"))
        let cleaned = String(trimmed.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" })
        return cleaned.isEmpty ? "komanavi-file" : String(cleaned.prefix(96))
    }

    private func ensureExtension(filename: String, mimeType: String?) -> String {
        if filename.contains(".") { return filename }
        let mime = (mimeType ?? "").lowercased()
        if mime.contains("png") { return "\(filename).png" }
        if mime.contains("jpeg") || mime.contains("jpg") { return "\(filename).jpg" }
        if mime.contains("webp") { return "\(filename).webp" }
        if mime.contains("calendar") { return "\(filename).ics" }
        if mime.contains("json") { return "\(filename).json" }
        if mime.contains("csv") { return "\(filename).csv" }
        return filename
    }
}
