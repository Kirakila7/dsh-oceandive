// OceanDiveHelper.swift — Zero-dependency native macOS companion for OceanDive Live.
//
// Compiles directly with Apple's built-in `swiftc` (no Xcode, no SwiftPM packages):
//   swiftc -O -framework AppKit -framework ApplicationServices -framework CoreGraphics -framework Carbon \
//     macos/OceanDiveHelper.swift -o ~/.oceandive/bin/oceandive-helper
//
// Capabilities:
//   doctor               Inspect Accessibility, Screen Recording, display & frontmost app
//   ax-tree [--max N]    Read live macOS Accessibility elements (AXSecureTextField auto-redacted)
//   find <query>         Fuzzy-match visible AX UI elements by semantic label
//   capture [--max-w N]  Fast JPEG screen capture (excludes sharingType=.none HUD windows)
//   act <json>           Execute CGEvent/NSWorkspace click, double, right, move, drag, scroll, type, press, open, url
//   hud                  Long-lived capture-excluded floating HUD pill, click-through annotation canvas,
//                        hard local Confirm/Cancel gate, physical mouse-move pause, and double-Esc emergency stop.

import Foundation
import AppKit
import ApplicationServices
import CoreGraphics
import Carbon.HIToolbox

// MARK: - JSON Helpers

func writeJSON(_ object: Any) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: []),
        let text = String(data: data, encoding: .utf8) else {
    return
  }
  FileHandle.standardOutput.write((text + "\n").data(using: .utf8)!)
}

func screenMetrics() -> (width: Double, height: Double, scale: Double) {
  if let screen = NSScreen.main {
    return (Double(screen.frame.width), Double(screen.frame.height), Double(screen.backingScaleFactor))
  }
  let bounds = CGDisplayBounds(CGMainDisplayID())
  return (Double(bounds.width), Double(bounds.height), 1.0)
}

func frontmostAppInfo() -> [String: Any] {
  guard let app = NSWorkspace.shared.frontmostApplication else { return [:] }
  return [
    "name": app.localizedName ?? "",
    "bundleId": app.bundleIdentifier ?? "",
    "pid": Int(app.processIdentifier),
  ]
}

// MARK: - Doctor

func runDoctor() {
  let axTrusted = AXIsProcessTrusted()
  let screenTrusted = CGPreflightScreenCaptureAccess()
  let metrics = screenMetrics()
  let v = ProcessInfo.processInfo.operatingSystemVersion
  let osVersion = "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
  writeJSON([
    "ok": true,
    "platform": "darwin",
    "osVersion": osVersion,
    "accessibility": axTrusted,
    "screenRecording": screenTrusted,
    "display": [
      "width": Int(metrics.width),
      "height": Int(metrics.height),
      "scale": metrics.scale,
    ],
    "frontmostApp": frontmostAppInfo(),
  ])
}

// MARK: - Accessibility Tree & Semantic Finder

struct AXItem {
  let ref: String
  let role: String
  let title: String
  let desc: String
  let label: String
  let x: Double
  let y: Double
  let width: Double
  let height: Double
  let secure: Bool

  var centerX: Double { x + width / 2.0 }
  var centerY: Double { y + height / 2.0 }

  func toDict() -> [String: Any] {
    return [
      "ref": ref,
      "role": role,
      "title": title,
      "description": desc,
      "label": label,
      "x": Int(x.rounded()),
      "y": Int(y.rounded()),
      "width": Int(width.rounded()),
      "height": Int(height.rounded()),
      "centerX": Int(centerX.rounded()),
      "centerY": Int(centerY.rounded()),
      "secure": secure,
    ]
  }
}

func axString(_ el: AXUIElement, _ attr: String) -> String {
  var value: CFTypeRef?
  let err = AXUIElementCopyAttributeValue(el, attr as CFString, &value)
  guard err == .success, let str = value as? String else { return "" }
  return str.trimmingCharacters(in: .whitespacesAndNewlines)
}

func axFrame(_ el: AXUIElement) -> CGRect? {
  var posVal: CFTypeRef?
  var sizeVal: CFTypeRef?
  guard AXUIElementCopyAttributeValue(el, kAXPositionAttribute as CFString, &posVal) == .success,
        AXUIElementCopyAttributeValue(el, kAXSizeAttribute as CFString, &sizeVal) == .success,
        let posRaw = posVal,
        let sizeRaw = sizeVal else {
    return nil
  }
  var pt = CGPoint.zero
  var sz = CGSize.zero
  guard AXValueGetValue(posRaw as! AXValue, .cgPoint, &pt),
        AXValueGetValue(sizeRaw as! AXValue, .cgSize, &sz) else {
    return nil
  }
  if sz.width <= 1 || sz.height <= 1 { return nil }
  return CGRect(origin: pt, size: sz)
}

func collectAXElements(maxElements: Int = 120, maxDepth: Int = 7) -> [AXItem] {
  guard AXIsProcessTrusted(), let app = NSWorkspace.shared.frontmostApplication else {
    return []
  }
  let root = AXUIElementCreateApplication(app.processIdentifier)
  var results: [AXItem] = []
  var queue: [(AXUIElement, Int)] = [(root, 0)]
  var idx = 0

  while idx < queue.count && results.count < maxElements {
    let (el, depth) = queue[idx]
    idx += 1

    let role = axString(el, kAXRoleAttribute)
    let isSecure = role == "AXSecureTextField" || axString(el, kAXSubroleAttribute) == "AXSecureTextField"
    let title = axString(el, kAXTitleAttribute)
    let desc = axString(el, kAXDescriptionAttribute)
    let placeholder = axString(el, "AXPlaceholderValue")
    let rawValue = isSecure ? "[REDACTED]" : axString(el, kAXValueAttribute)
    let shortValue = rawValue.count <= 80 ? rawValue : String(rawValue.prefix(80))

    let label = [title, desc, placeholder, isSecure ? "password field" : shortValue]
      .first { !$0.isEmpty } ?? ""

    if let rect = axFrame(el), !label.isEmpty || isSecure || role == "AXButton" || role == "AXTextField" || role == "AXLink" || role == "AXMenuItem" {
      let ref = "t\(results.count + 1)"
      results.append(AXItem(
        ref: ref,
        role: role,
        title: title,
        desc: desc,
        label: label.isEmpty ? role : label,
        x: Double(rect.origin.x),
        y: Double(rect.origin.y),
        width: Double(rect.size.width),
        height: Double(rect.size.height),
        secure: isSecure
      ))
    }

    if depth < maxDepth {
      var childrenVal: CFTypeRef?
      if AXUIElementCopyAttributeValue(el, kAXChildrenAttribute as CFString, &childrenVal) == .success,
         let children = childrenVal as? [AXUIElement] {
        for child in children.prefix(40) {
          queue.append((child, depth + 1))
        }
      }
    }
  }
  return results
}

func runAXTree(maxElements: Int) {
  let started = CFAbsoluteTimeGetCurrent()
  let items = collectAXElements(maxElements: maxElements)
  let elapsedMs = Int(((CFAbsoluteTimeGetCurrent() - started) * 1000.0).rounded())
  writeJSON([
    "ok": true,
    "accessibility": AXIsProcessTrusted(),
    "frontmostApp": frontmostAppInfo(),
    "elapsedMs": elapsedMs,
    "elements": items.map { $0.toDict() },
  ])
}

func scoreElement(_ item: AXItem, query: String) -> Int {
  let q = query.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
  if q.isEmpty { return 0 }
  if item.ref.lowercased() == q { return 1000 }
  let haystack = [item.title, item.desc, item.label, item.role].joined(separator: " ").lowercased()
  if item.title.lowercased() == q || item.label.lowercased() == q { return 500 }
  if item.title.lowercased().contains(q) || item.label.lowercased().contains(q) { return 300 }
  if haystack.contains(q) { return 200 }
  let words = q.split(separator: " ").map(String.init).filter { !$0.isEmpty }
  if words.isEmpty { return 0 }
  let hits = words.filter { haystack.contains($0) }.count
  return hits > 0 ? hits * 80 / words.count : 0
}

func runFind(query: String) {
  let started = CFAbsoluteTimeGetCurrent()
  let items = collectAXElements(maxElements: 160)
  let scored = items
    .map { (item: $0, score: scoreElement($0, query: query)) }
    .filter { $0.score > 0 }
    .sorted { $0.score > $1.score }
  let elapsedMs = Int(((CFAbsoluteTimeGetCurrent() - started) * 1000.0).rounded())
  let matches: [[String: Any]] = scored.prefix(5).map { pair in
    var d = pair.item.toDict()
    d["score"] = pair.score
    return d
  }
  writeJSON([
    "ok": true,
    "found": !matches.isEmpty,
    "query": query,
    "elapsedMs": elapsedMs,
    "best": matches.first ?? NSNull(),
    "matches": matches,
  ])
}

// MARK: - Capture

func runCapture(maxWidth: Int, quality: Double) {
  let started = CFAbsoluteTimeGetCurrent()
  let metrics = screenMetrics()
  let tmpPath = NSTemporaryDirectory() + "oceandive-cap-\(UUID().uuidString).jpg"
  defer { try? FileManager.default.removeItem(atPath: tmpPath) }

  let proc = Process()
  proc.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  proc.arguments = ["-x", "-C", "-t", "jpg", tmpPath]
  do {
    try proc.run()
    proc.waitUntilExit()
  } catch {
    writeJSON(["ok": false, "error": "screencapture launch failed: \(error.localizedDescription)"])
    return
  }

  guard proc.terminationStatus == 0,
        let rawData = try? Data(contentsOf: URL(fileURLWithPath: tmpPath)),
        let image = NSImage(data: rawData),
        let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    writeJSON([
      "ok": false,
      "error": "Screen capture failed. Grant Screen Recording permission in System Settings > Privacy & Security > Screen Recording.",
      "screenRecording": CGPreflightScreenCaptureAccess(),
    ])
    return
  }

  let srcW = cgImage.width
  let srcH = cgImage.height
  let targetW = min(srcW, max(320, maxWidth))
  let targetH = max(180, Int((Double(srcH) * Double(targetW) / Double(srcW)).rounded()))

  let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: targetW,
    pixelsHigh: targetH,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
  )

  var jpegData = rawData
  if let rep = rep {
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGraphicsContext.current?.imageInterpolation = .medium
    image.draw(in: NSRect(x: 0, y: 0, width: targetW, height: targetH))
    NSGraphicsContext.restoreGraphicsState()
    if let encoded = rep.representation(using: .jpeg, properties: [.compressionFactor: NSNumber(value: quality)]) {
      jpegData = encoded
    }
  }

  let captureMs = Int(((CFAbsoluteTimeGetCurrent() - started) * 1000.0).rounded())
  writeJSON([
    "ok": true,
    "width": targetW,
    "height": targetH,
    "logicalWidth": Int(metrics.width),
    "logicalHeight": Int(metrics.height),
    "scale": metrics.scale,
    "captureMs": captureMs,
    "mimeType": "image/jpeg",
    "dataBase64": jpegData.base64EncodedString(),
  ])
}

// MARK: - Action Execution (CGEvent + NSWorkspace)

func keyCodeFor(_ key: String) -> CGKeyCode? {
  let map: [String: Int] = [
    "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D,
    "e": kVK_ANSI_E, "f": kVK_ANSI_F, "g": kVK_ANSI_G, "h": kVK_ANSI_H,
    "i": kVK_ANSI_I, "j": kVK_ANSI_J, "k": kVK_ANSI_K, "l": kVK_ANSI_L,
    "m": kVK_ANSI_M, "n": kVK_ANSI_N, "o": kVK_ANSI_O, "p": kVK_ANSI_P,
    "q": kVK_ANSI_Q, "r": kVK_ANSI_R, "s": kVK_ANSI_S, "t": kVK_ANSI_T,
    "u": kVK_ANSI_U, "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X,
    "y": kVK_ANSI_Y, "z": kVK_ANSI_Z,
    "0": kVK_ANSI_0, "1": kVK_ANSI_1, "2": kVK_ANSI_2, "3": kVK_ANSI_3,
    "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6, "7": kVK_ANSI_7,
    "8": kVK_ANSI_8, "9": kVK_ANSI_9,
    "-": kVK_ANSI_Minus, "=": kVK_ANSI_Equal, "[": kVK_ANSI_LeftBracket, "]": kVK_ANSI_RightBracket,
    "enter": kVK_Return, "return": kVK_Return, "tab": kVK_Tab, "space": kVK_Space,
    "backspace": kVK_Delete, "delete": kVK_ForwardDelete, "escape": kVK_Escape, "esc": kVK_Escape,
    "up": kVK_UpArrow, "down": kVK_DownArrow, "left": kVK_LeftArrow, "right": kVK_RightArrow,
  ]
  if let code = map[key.lowercased()] { return CGKeyCode(code) }
  return nil
}

func postClick(x: Double, y: Double, button: CGMouseButton = .left, clicks: Int64 = 1) {
  let pt = CGPoint(x: x, y: y)
  let downType: CGEventType = button == .right ? .rightMouseDown : .leftMouseDown
  let upType: CGEventType = button == .right ? .rightMouseUp : .leftMouseUp
  if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left) {
    move.post(tap: .cghidEventTap)
  }
  for c in 1...clicks {
    if let down = CGEvent(mouseEventSource: nil, mouseType: downType, mouseCursorPosition: pt, mouseButton: button),
       let up = CGEvent(mouseEventSource: nil, mouseType: upType, mouseCursorPosition: pt, mouseButton: button) {
      down.setIntegerValueField(.mouseEventClickState, value: c)
      up.setIntegerValueField(.mouseEventClickState, value: c)
      down.post(tap: .cghidEventTap)
      up.post(tap: .cghidEventTap)
    }
  }
}

func postType(_ text: String) {
  let utf16 = Array(text.utf16)
  let chunkSize = 16
  var i = 0
  while i < utf16.count {
    let end = min(i + chunkSize, utf16.count)
    var slice = Array(utf16[i..<end])
    if let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true),
       let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false) {
      down.keyboardSetUnicodeString(stringLength: slice.count, unicodeString: &slice)
      up.keyboardSetUnicodeString(stringLength: slice.count, unicodeString: &slice)
      down.post(tap: .cghidEventTap)
      up.post(tap: .cghidEventTap)
    }
    i = end
  }
}

func postCombo(_ combo: String) -> Bool {
  let parts = combo.lowercased().split(separator: "+").map(String.init)
  guard let keyPart = parts.last, let code = keyCodeFor(keyPart) else { return false }
  var flags: CGEventFlags = []
  for mod in parts.dropLast() {
    switch mod {
    case "cmd", "command", "meta", "super": flags.insert(.maskCommand)
    case "ctrl", "control": flags.insert(.maskControl)
    case "alt", "opt", "option": flags.insert(.maskAlternate)
    case "shift": flags.insert(.maskShift)
    default: break
    }
  }
  if let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true),
     let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false) {
    down.flags = flags
    up.flags = flags
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    return true
  }
  return false
}

func runAct(jsonText: String) {
  let started = CFAbsoluteTimeGetCurrent()
  guard let data = jsonText.data(using: .utf8),
        let cmd = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let verb = cmd["verb"] as? String else {
    writeJSON(["ok": false, "error": "invalid action JSON"])
    return
  }

  switch verb {
  case "click":
    let x = (cmd["x"] as? NSNumber)?.doubleValue ?? Double(NSEvent.mouseLocation.x)
    let y = (cmd["y"] as? NSNumber)?.doubleValue ?? (screenMetrics().height - Double(NSEvent.mouseLocation.y))
    postClick(x: x, y: y, button: .left, clicks: 1)
  case "double":
    guard let x = (cmd["x"] as? NSNumber)?.doubleValue, let y = (cmd["y"] as? NSNumber)?.doubleValue else {
      writeJSON(["ok": false, "error": "double requires x and y"]); return
    }
    postClick(x: x, y: y, button: .left, clicks: 2)
  case "right":
    guard let x = (cmd["x"] as? NSNumber)?.doubleValue, let y = (cmd["y"] as? NSNumber)?.doubleValue else {
      writeJSON(["ok": false, "error": "right requires x and y"]); return
    }
    postClick(x: x, y: y, button: .right, clicks: 1)
  case "move":
    guard let x = (cmd["x"] as? NSNumber)?.doubleValue, let y = (cmd["y"] as? NSNumber)?.doubleValue else {
      writeJSON(["ok": false, "error": "move requires x and y"]); return
    }
    if let ev = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left) {
      ev.post(tap: .cghidEventTap)
    }
  case "drag":
    guard let x1 = (cmd["x1"] as? NSNumber)?.doubleValue, let y1 = (cmd["y1"] as? NSNumber)?.doubleValue,
          let x2 = (cmd["x2"] as? NSNumber)?.doubleValue, let y2 = (cmd["y2"] as? NSNumber)?.doubleValue else {
      writeJSON(["ok": false, "error": "drag requires x1, y1, x2, y2"]); return
    }
    let p1 = CGPoint(x: x1, y: y1)
    let p2 = CGPoint(x: x2, y: y2)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: p1, mouseButton: .left)?.post(tap: .cghidEventTap)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseDragged, mouseCursorPosition: p2, mouseButton: .left)?.post(tap: .cghidEventTap)
    CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: p2, mouseButton: .left)?.post(tap: .cghidEventTap)
  case "scroll":
    let dx = Int32((cmd["dx"] as? NSNumber)?.intValue ?? 0)
    let dy = Int32((cmd["dy"] as? NSNumber)?.intValue ?? 0)
    if let x = (cmd["x"] as? NSNumber)?.doubleValue, let y = (cmd["y"] as? NSNumber)?.doubleValue {
      CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)?.post(tap: .cghidEventTap)
    }
    if let ev = CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0) {
      ev.post(tap: .cghidEventTap)
    }
  case "type":
    let text = (cmd["text"] as? String) ?? ""
    postType(text)
  case "press":
    let combo = (cmd["combo"] as? String) ?? ""
    if !postCombo(combo) {
      writeJSON(["ok": false, "error": "unsupported key combo \(combo)"]); return
    }
  case "open", "focus":
    let appName = (cmd["app"] as? String) ?? ""
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    proc.arguments = ["-a", appName]
    try? proc.run()
    proc.waitUntilExit()
    if proc.terminationStatus != 0 {
      writeJSON(["ok": false, "error": "could not open app \(appName)"]); return
    }
  case "url":
    if let urlStr = cmd["url"] as? String, let url = URL(string: urlStr) {
      NSWorkspace.shared.open(url)
    }
  default:
    writeJSON(["ok": false, "error": "unsupported verb \(verb)"]); return
  }

  let dispatchMs = Int(((CFAbsoluteTimeGetCurrent() - started) * 1000.0).rounded())
  writeJSON(["ok": true, "verb": verb, "dispatchMs": dispatchMs])
}

// MARK: - Capture-Excluded Floating HUD + Annotation Canvas + Input Monitors

struct DrawShape {
  let kind: String
  let x: Double
  let y: Double
  let x2: Double
  let y2: Double
  let radius: Double
  let number: Int
  let text: String
}

final class AnnotationCanvasView: NSView {
  var shapes: [DrawShape] = []

  override var isFlipped: Bool { true }

  override func draw(_ dirtyRect: NSRect) {
    NSColor.clear.setFill()
    dirtyRect.fill()

    let cyan = NSColor(calibratedRed: 0.32, green: 0.81, blue: 0.86, alpha: 0.96)
    let indigo = NSColor(calibratedRed: 0.28, green: 0.39, blue: 0.86, alpha: 0.96)
    let badgeBg = NSColor(calibratedRed: 0.08, green: 0.13, blue: 0.24, alpha: 0.90)

    for s in shapes {
      switch s.kind {
      case "circle":
        let r = max(14.0, s.radius)
        let rect = NSRect(x: s.x - r, y: s.y - r, width: r * 2, height: r * 2)
        let outer = NSBezierPath(ovalIn: rect.insetBy(dx: -4, dy: -4))
        cyan.withAlphaComponent(0.28).setStroke()
        outer.lineWidth = 6
        outer.stroke()
        let ring = NSBezierPath(ovalIn: rect)
        indigo.setStroke()
        ring.lineWidth = 3
        ring.stroke()

      case "arrow":
        let path = NSBezierPath()
        path.move(to: NSPoint(x: s.x, y: s.y))
        path.line(to: NSPoint(x: s.x2, y: s.y2))
        cyan.setStroke()
        path.lineWidth = 3.5
        path.lineCapStyle = .round
        path.stroke()

        let angle = atan2(s.y2 - s.y, s.x2 - s.x)
        let headLen: Double = 14
        let head = NSBezierPath()
        head.move(to: NSPoint(x: s.x2, y: s.y2))
        head.line(to: NSPoint(x: s.x2 - headLen * cos(angle - 0.45), y: s.y2 - headLen * sin(angle - 0.45)))
        head.move(to: NSPoint(x: s.x2, y: s.y2))
        head.line(to: NSPoint(x: s.x2 - headLen * cos(angle + 0.45), y: s.y2 - headLen * sin(angle + 0.45)))
        indigo.setStroke()
        head.lineWidth = 3.5
        head.lineCapStyle = .round
        head.stroke()

      case "step", "label":
        let labelText = s.kind == "step" ? "\(s.number). \(s.text)" : s.text
        let attrs: [NSAttributedString.Key: Any] = [
          .font: NSFont.systemFont(ofSize: 13, weight: .semibold),
          .foregroundColor: NSColor.white,
        ]
        let size = (labelText as NSString).size(withAttributes: attrs)
        let box = NSRect(x: s.x + 12, y: max(12, s.y - 16), width: size.width + 20, height: size.height + 10)
        let bg = NSBezierPath(roundedRect: box, xRadius: 10, yRadius: 10)
        badgeBg.setFill()
        bg.fill()
        cyan.setStroke()
        bg.lineWidth = 1.5
        bg.stroke()
        (labelText as NSString).draw(at: NSPoint(x: box.minX + 10, y: box.minY + 5), withAttributes: attrs)

        let dot = NSBezierPath(ovalIn: NSRect(x: s.x - 6, y: s.y - 6, width: 12, height: 12))
        cyan.setFill()
        dot.fill()

      case "answer":
        let attrs: [NSAttributedString.Key: Any] = [
          .font: NSFont.systemFont(ofSize: 14, weight: .medium),
          .foregroundColor: NSColor.white,
        ]
        let maxW: CGFloat = 460
        let rect = (s.text as NSString).boundingRect(with: NSSize(width: maxW, height: 200), options: [.usesLineFragmentOrigin], attributes: attrs)
        let boxW = min(maxW + 28, rect.width + 28)
        let boxH = rect.height + 22
        let box = NSRect(x: (bounds.width - boxW) / 2, y: 84, width: boxW, height: boxH)
        let card = NSBezierPath(roundedRect: box, xRadius: 14, yRadius: 14)
        badgeBg.setFill()
        card.fill()
        cyan.setStroke()
        card.lineWidth = 1.5
        card.stroke()
        (s.text as NSString).draw(in: box.insetBy(dx: 14, dy: 11), withAttributes: attrs)

      default:
        break
      }
    }
  }
}

final class OceanDiveHUDApp: NSObject, NSApplicationDelegate {
  var pillPanel: NSPanel!
  var confirmPanel: NSPanel!
  var canvasWindow: NSWindow!
  var canvasView: AnnotationCanvasView!
  var statusLabel: NSTextField!
  var modeBadge: NSTextField!
  var confirmTitleLabel: NSTextField!
  var confirmReasonLabel: NSTextField!
  var activeConfirmId: String?
  var aiActive = false
  var lastMouseLoc: NSPoint?
  var lastEscTime: TimeInterval = 0
  var fadeTimer: Timer?

  func applicationDidFinishLaunching(_ notification: Notification) {
    setupCanvas()
    setupPill()
    setupConfirmPanel()
    setupGlobalMonitors()
    startStdinReader()
    writeJSON(["event": "hud_ready", "sharingExcluded": true])
  }

  var recordVisible = ProcessInfo.processInfo.environment["OCEANDIVE_HUD_RECORDABLE"] == "1"

  func setupCanvas() {
    let frame = NSScreen.main?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    canvasWindow = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
    canvasWindow.isOpaque = false
    canvasWindow.backgroundColor = .clear
    canvasWindow.ignoresMouseEvents = true
    canvasWindow.level = .screenSaver
    canvasWindow.sharingType = recordVisible ? .readOnly : .none // Excluded from captures unless recording demo
    canvasWindow.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    canvasView = AnnotationCanvasView(frame: frame)
    canvasWindow.contentView = canvasView
    canvasWindow.orderFrontRegardless()
  }

  func setupPill() {
    let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let pillW: CGFloat = 492
    let pillH: CGFloat = 44
    let origin = NSPoint(x: screen.midX - pillW / 2, y: screen.maxY - pillH - 14)

    pillPanel = NSPanel(
      contentRect: NSRect(origin: origin, size: NSSize(width: pillW, height: pillH)),
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered,
      defer: false
    )
    pillPanel.isOpaque = false
    pillPanel.backgroundColor = .clear
    pillPanel.level = .floating
    pillPanel.sharingType = recordVisible ? .readOnly : .none // Excluded from captures unless recording demo
    pillPanel.isMovableByWindowBackground = true
    pillPanel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

    let root = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: pillW, height: pillH))
    root.material = .hudWindow
    root.blendingMode = .behindWindow
    root.state = .active
    root.wantsLayer = true
    root.layer?.cornerRadius = 22
    root.layer?.borderWidth = 1
    root.layer?.borderColor = NSColor(calibratedRed: 0.32, green: 0.81, blue: 0.86, alpha: 0.45).cgColor

    modeBadge = NSTextField(labelWithString: "OceanDive")
    modeBadge.frame = NSRect(x: 16, y: 13, width: 132, height: 18)
    modeBadge.font = NSFont.systemFont(ofSize: 12, weight: .bold)
    modeBadge.textColor = NSColor(calibratedRed: 0.45, green: 0.88, blue: 0.94, alpha: 1.0)

    statusLabel = NSTextField(labelWithString: "Ready · Double-Esc stops")
    statusLabel.frame = NSRect(x: 152, y: 13, width: 256, height: 18)
    statusLabel.font = NSFont.systemFont(ofSize: 12, weight: .medium)
    statusLabel.textColor = .white
    statusLabel.lineBreakMode = .byTruncatingTail

    let stopBtn = NSButton(title: "Stop", target: self, action: #selector(handleStopClick))
    stopBtn.frame = NSRect(x: pillW - 76, y: 8, width: 62, height: 28)
    stopBtn.bezelStyle = .rounded
    stopBtn.contentTintColor = NSColor.systemRed

    root.addSubview(modeBadge)
    root.addSubview(statusLabel)
    root.addSubview(stopBtn)
    pillPanel.contentView = root
    pillPanel.orderFrontRegardless()
  }

  func setupConfirmPanel() {
    let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let w: CGFloat = 420
    let h: CGFloat = 128
    let origin = NSPoint(x: screen.midX - w / 2, y: screen.maxY - h - 70)

    confirmPanel = NSPanel(
      contentRect: NSRect(origin: origin, size: NSSize(width: w, height: h)),
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered,
      defer: false
    )
    confirmPanel.isOpaque = false
    confirmPanel.backgroundColor = .clear
    confirmPanel.level = .floating
    confirmPanel.sharingType = recordVisible ? .readOnly : .none
    confirmPanel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

    let box = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: w, height: h))
    box.material = .hudWindow
    box.state = .active
    box.wantsLayer = true
    box.layer?.cornerRadius = 16
    box.layer?.borderWidth = 1.5
    box.layer?.borderColor = NSColor.systemOrange.withAlphaComponent(0.75).cgColor

    confirmTitleLabel = NSTextField(labelWithString: "Confirm high-risk action?")
    confirmTitleLabel.frame = NSRect(x: 16, y: h - 34, width: w - 32, height: 20)
    confirmTitleLabel.font = NSFont.systemFont(ofSize: 13, weight: .bold)
    confirmTitleLabel.textColor = .white

    confirmReasonLabel = NSTextField(wrappingLabelWithString: "")
    confirmReasonLabel.frame = NSRect(x: 16, y: 46, width: w - 32, height: 42)
    confirmReasonLabel.font = NSFont.systemFont(ofSize: 11.5)
    confirmReasonLabel.textColor = NSColor.white.withAlphaComponent(0.86)

    let cancelBtn = NSButton(title: "Cancel", target: self, action: #selector(handleConfirmDeny))
    cancelBtn.frame = NSRect(x: w - 180, y: 12, width: 76, height: 28)
    cancelBtn.bezelStyle = .rounded

    let okBtn = NSButton(title: "Confirm", target: self, action: #selector(handleConfirmApprove))
    okBtn.frame = NSRect(x: w - 96, y: 12, width: 80, height: 28)
    okBtn.bezelStyle = .rounded
    okBtn.keyEquivalent = "\r"

    box.addSubview(confirmTitleLabel)
    box.addSubview(confirmReasonLabel)
    box.addSubview(cancelBtn)
    box.addSubview(okBtn)
    confirmPanel.contentView = box
  }

  func setupGlobalMonitors() {
    NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDown]) { [weak self] event in
      guard let self = self, self.aiActive else { return }
      let loc = event.locationInWindow
      if let prev = self.lastMouseLoc {
        let dist = hypot(loc.x - prev.x, loc.y - prev.y)
        if dist > 18 {
          self.aiActive = false
          writeJSON(["event": "user_interrupt", "reason": "mouse_moved", "distance": Int(dist)])
          DispatchQueue.main.async {
            self.statusLabel.stringValue = "Paused · You took the mouse"
          }
        }
      }
      self.lastMouseLoc = loc
    }

    NSEvent.addGlobalMonitorForEvents(matching: [.keyDown]) { [weak self] event in
      guard let self = self else { return }
      if event.keyCode == UInt16(kVK_Escape) {
        let now = Date().timeIntervalSince1970
        if now - self.lastEscTime < 0.6 {
          self.aiActive = false
          self.lastEscTime = 0
          writeJSON(["event": "emergency_stop", "reason": "double_escape"])
          DispatchQueue.main.async {
            self.canvasView.shapes = []
            self.canvasView.needsDisplay = true
            self.confirmPanel.orderOut(nil)
            self.statusLabel.stringValue = "Stopped (Double-Esc)"
          }
        } else {
          self.lastEscTime = now
        }
      }
    }
  }

  @objc func handleStopClick() {
    aiActive = false
    canvasView.shapes = []
    canvasView.needsDisplay = true
    confirmPanel.orderOut(nil)
    statusLabel.stringValue = "Stopped by user"
    writeJSON(["event": "emergency_stop", "reason": "hud_stop_button"])
  }

  @objc func handleConfirmApprove() {
    guard let id = activeConfirmId else { return }
    activeConfirmId = nil
    confirmPanel.orderOut(nil)
    writeJSON(["event": "confirm_response", "id": id, "approved": true])
  }

  @objc func handleConfirmDeny() {
    guard let id = activeConfirmId else { return }
    activeConfirmId = nil
    confirmPanel.orderOut(nil)
    writeJSON(["event": "confirm_response", "id": id, "approved": false])
  }

  func startStdinReader() {
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8),
              let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let op = msg["op"] as? String else {
          continue
        }
        DispatchQueue.main.async {
          self?.handleCommand(op: op, msg: msg)
        }
      }
      DispatchQueue.main.async {
        NSApp.terminate(nil)
      }
    }
  }

  func handleCommand(op: String, msg: [String: Any]) {
    switch op {
    case "status":
      if let mode = msg["mode"] as? String {
        modeBadge.stringValue = "OceanDive · \(mode)"
      }
      if let text = msg["text"] as? String {
        statusLabel.stringValue = text
      }
      if let active = msg["aiActive"] as? Bool {
        aiActive = active
        if active { lastMouseLoc = NSEvent.mouseLocation }
      }

    case "draw":
      let rawShapes = (msg["shapes"] as? [[String: Any]]) ?? []
      if rawShapes.contains(where: { ($0["kind"] as? String) == "clear" }) {
        canvasView.shapes = []
      } else {
        let parsed = rawShapes.map { item in
          DrawShape(
            kind: (item["kind"] as? String) ?? "circle",
            x: (item["x"] as? NSNumber)?.doubleValue ?? 0,
            y: (item["y"] as? NSNumber)?.doubleValue ?? 0,
            x2: (item["x2"] as? NSNumber)?.doubleValue ?? 0,
            y2: (item["y2"] as? NSNumber)?.doubleValue ?? 0,
            radius: (item["radius"] as? NSNumber)?.doubleValue ?? 28,
            number: (item["number"] as? NSNumber)?.intValue ?? 1,
            text: (item["text"] as? String) ?? ""
          )
        }
        canvasView.shapes = parsed
        let ttl = (msg["ttlMs"] as? NSNumber)?.doubleValue ?? 6000.0
        fadeTimer?.invalidate()
        fadeTimer = Timer.scheduledTimer(withTimeInterval: max(1.0, ttl / 1000.0), repeats: false) { [weak self] _ in
          self?.canvasView.shapes = []
          self?.canvasView.needsDisplay = true
        }
      }
      canvasView.needsDisplay = true

    case "confirm":
      let id = (msg["id"] as? String) ?? ""
      let summary = (msg["summary"] as? String) ?? "Confirm high-risk action?"
      let reason = (msg["reason"] as? String) ?? ""
      activeConfirmId = id
      confirmTitleLabel.stringValue = "Confirm: \(summary)"
      confirmReasonLabel.stringValue = reason
      confirmPanel.orderFrontRegardless()

    case "clear":
      canvasView.shapes = []
      canvasView.needsDisplay = true
      confirmPanel.orderOut(nil)

    case "quit":
      NSApp.terminate(nil)

    default:
      break
    }
  }
}

func runHUD() {
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  let delegate = OceanDiveHUDApp()
  app.delegate = delegate
  app.run()
}

// MARK: - CLI Entrypoint

let args = Array(CommandLine.arguments.dropFirst())
let cmd = args.first ?? "doctor"

switch cmd {
case "doctor":
  runDoctor()
case "ax-tree":
  let maxIdx = args.firstIndex(of: "--max").map { $0 + 1 }
  let maxN = (maxIdx != nil && maxIdx! < args.count) ? (Int(args[maxIdx!]) ?? 120) : 120
  runAXTree(maxElements: maxN)
case "find":
  let query = args.dropFirst().joined(separator: " ")
  runFind(query: query)
case "capture":
  let wIdx = args.firstIndex(of: "--max-width").map { $0 + 1 }
  let qIdx = args.firstIndex(of: "--quality").map { $0 + 1 }
  let maxW = (wIdx != nil && wIdx! < args.count) ? (Int(args[wIdx!]) ?? 1280) : 1280
  let quality = (qIdx != nil && qIdx! < args.count) ? (Double(args[qIdx!]) ?? 0.65) : 0.65
  runCapture(maxWidth: maxW, quality: quality)
case "act":
  let payload = args.dropFirst().joined(separator: " ")
  runAct(jsonText: payload)
case "hud":
  runHUD()
default:
  writeJSON(["ok": false, "error": "unknown subcommand \(cmd)"])
  exit(1)
}
