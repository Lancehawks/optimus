import { DateTimePickerAndroid, type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Alert, Platform } from "react-native";

// The system date and time dialogs work in the phone's own zone, so wall
// values ("2026-11-27", "14:30") pass through as phone-local Dates: the
// numbers shown are the numbers returned, whatever zone the member uses.

function wallDateObject(key: string, time = "09:00") {
  const [year, month, day] = key.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes);
}

const pad = (value: number) => String(value).padStart(2, "0");

function unsupported() {
  Alert.alert("Not available", "Pick dates on the web for now.");
}

// Resolves to a "YYYY-MM-DD" key, `null` when cleared (with `clearable`), or
// `undefined` when dismissed.
export function pickDate(current: string, { clearable = false } = {}): Promise<string | null | undefined> {
  if (Platform.OS !== "android") {
    unsupported();
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    DateTimePickerAndroid.open({
      value: wallDateObject(current),
      mode: "date",
      ...(clearable ? { neutralButton: { label: "Clear" } } : {}),
      onChange: (event: DateTimePickerEvent, date?: Date) => {
        if (event.type === "neutralButtonPressed") resolve(null);
        else if (event.type !== "set" || !date) resolve(undefined);
        else resolve(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`);
      },
    });
  });
}

// Resolves to "HH:MM", or `undefined` when dismissed.
export function pickTime(current: string): Promise<string | undefined> {
  if (Platform.OS !== "android") {
    unsupported();
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    DateTimePickerAndroid.open({
      value: wallDateObject("2000-01-01", current),
      mode: "time",
      onChange: (event: DateTimePickerEvent, date?: Date) => {
        if (event.type !== "set" || !date) resolve(undefined);
        else resolve(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
      },
    });
  });
}
