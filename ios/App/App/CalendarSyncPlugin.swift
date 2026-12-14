import Foundation
import EventKit
import Capacitor

/**
 * Directly creates/updates a dedicated "KomaNavi 時間割" calendar via EventKit
 * so iOS users can sync recurring weekly courses in one tap.
 */
@objc(CalendarSyncPlugin)
public final class CalendarSyncPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "CalendarSyncPlugin"
    public let jsName = "CalendarSync"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "syncTimetable", returnType: CAPPluginReturnPromise)
    ]

    private let eventStore = EKEventStore()
    private let defaultCalendarName = "KomaNavi 時間割"

    @objc func syncTimetable(_ call: CAPPluginCall) {
        let rawEvents = call.getArray("events", JSObject.self) ?? []
        let calendarNameRaw = call.getString("calendarName") ?? defaultCalendarName
        let calendarName = calendarNameRaw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? defaultCalendarName
            : calendarNameRaw.trimmingCharacters(in: .whitespacesAndNewlines)

        if rawEvents.isEmpty {
            call.resolve([
                "syncedCount": 0,
                "calendarName": calendarName
            ])
            return
        }

        requestCalendarAccess { [weak self] granted, error in
            guard let self else {
                call.reject("Plugin instance released", "UNAVAILABLE")
                return
            }
            if !granted {
                call.reject(error?.localizedDescription ?? "Calendar permission denied", "PERMISSION_DENIED", error)
                return
            }

            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let count = try self.replaceTimetableEvents(rawEvents: rawEvents, calendarName: calendarName)
                    call.resolve([
                        "syncedCount": count,
                        "calendarName": calendarName
                    ])
                } catch {
                    call.reject("Failed to sync timetable to Apple Calendar: \(error.localizedDescription)", "SYNC_FAILED", error)
                }
            }
        }
    }

    private func requestCalendarAccess(completion: @escaping (Bool, Error?) -> Void) {
        if #available(iOS 17.0, *) {
            eventStore.requestFullAccessToEvents { granted, error in
                completion(granted, error)
            }
        } else {
            eventStore.requestAccess(to: .event) { granted, error in
                completion(granted, error)
            }
        }
    }

    private func replaceTimetableEvents(rawEvents: [JSObject], calendarName: String) throws -> Int {
        let calendar = try getOrCreateDedicatedCalendar(title: calendarName)

        // Delete prior KomaNavi events in the dedicated calendar only.
        let now = Date()
        let pastStart = now.addingTimeInterval(-365 * 24 * 3600)
        let futureEnd = now.addingTimeInterval(2 * 365 * 24 * 3600)
        let predicate = eventStore.predicateForEvents(withStart: pastStart, end: futureEnd, calendars: [calendar])
        let existingEvents = eventStore.events(matching: predicate)
        var removedIds = Set<String>()
        for existing in existingEvents {
            if let eid = existing.eventIdentifier, removedIds.contains(eid) {
                continue
            }
            if let eid = existing.eventIdentifier {
                removedIds.insert(eid)
            }
            try eventStore.remove(existing, span: .futureEvents, commit: false)
        }

        var savedCount = 0
        for item in rawEvents {
            guard let titleRaw = item["title"] as? String else { continue }
            let title = titleRaw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !title.isEmpty else { continue }

            let startMs = (item["startMs"] as? NSNumber)?.doubleValue ?? 0
            let endMs = (item["endMs"] as? NSNumber)?.doubleValue ?? 0
            guard startMs > 0, endMs > startMs else { continue }

            let ev = EKEvent(eventStore: eventStore)
            ev.calendar = calendar
            ev.title = title
            if let location = item["location"] as? String, !location.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                ev.location = location.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if let notes = item["description"] as? String, !notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                ev.notes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            let tzId = (item["timezone"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
            ev.timeZone = TimeZone(identifier: (tzId?.isEmpty == false ? tzId! : "Asia/Tokyo")) ?? TimeZone(identifier: "Asia/Tokyo")
            ev.startDate = Date(timeIntervalSince1970: startMs / 1000.0)
            ev.endDate = Date(timeIntervalSince1970: endMs / 1000.0)

            let byDay = (item["byDay"] as? String)?.uppercased() ?? "MO"
            let count = (item["recurrenceCount"] as? NSNumber)?.intValue ?? 15
            if let weekday = ekWeekday(from: byDay) {
                let rule = EKRecurrenceRule(
                    recurrenceWith: .weekly,
                    interval: 1,
                    daysOfTheWeek: [EKRecurrenceDayOfWeek(weekday)],
                    daysOfTheMonth: nil,
                    monthsOfTheYear: nil,
                    weeksOfTheYear: nil,
                    daysOfTheYear: nil,
                    setPositions: nil,
                    end: count > 0 ? EKRecurrenceEnd(occurrenceCount: count) : nil
                )
                ev.addRecurrenceRule(rule)
            }

            try eventStore.save(ev, span: .thisEvent, commit: false)
            savedCount += 1
        }

        try eventStore.commit()
        return savedCount
    }

    private func getOrCreateDedicatedCalendar(title: String) throws -> EKCalendar {
        if let existing = eventStore.calendars(for: .event).first(where: { $0.title == title && $0.allowsContentModifications }) {
            return existing
        }

        let calendar = EKCalendar(for: .event, eventStore: eventStore)
        calendar.title = title
        calendar.source =
            eventStore.defaultCalendarForNewEvents?.source ??
            eventStore.sources.first(where: { $0.sourceType == .calDAV || $0.sourceType == .local }) ??
            eventStore.sources.first

        try eventStore.saveCalendar(calendar, commit: true)
        return calendar
    }

    private func ekWeekday(from code: String) -> EKWeekday? {
        switch code {
        case "MO": return .monday
        case "TU": return .tuesday
        case "WE": return .wednesday
        case "TH": return .thursday
        case "FR": return .friday
        case "SA": return .saturday
        case "SU": return .sunday
        default: return nil
        }
    }
}
