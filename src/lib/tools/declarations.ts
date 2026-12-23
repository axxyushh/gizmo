import { Behavior, Type, type FunctionDeclaration, type Schema } from "@google/genai";

const str = (description: string, values?: readonly string[]): Schema =>
  values ? { type: Type.STRING, description, enum: [...values] } : { type: Type.STRING, description };
const num = (description: string): Schema => ({ type: Type.NUMBER, description });

function fn(name: string, description: string, properties: Record<string, Schema> = {}, required: string[] = []): FunctionDeclaration {
  return {
    name,
    description,
    // Blocking: the model must wait for the real result before answering.
    behavior: Behavior.BLOCKING,
    ...(Object.keys(properties).length ? { parameters: { type: Type.OBJECT, properties, required } } : {}),
  };
}

const dueFields = {
  in_minutes: num("Minutes from now. Use this for relative times."),
  due_at: str("Local date-time, e.g. 2026-03-05T09:00. Use for absolute times."),
};

export const declarations: FunctionDeclaration[] = [
  fn("get_datetime", "Current date and time, optionally in an IANA time zone.", { time_zone: str("e.g. Europe/Paris") }),
  fn("date_calculate", "Add to a date, or measure the difference between two dates.", {
    operation: str("add or difference", ["add", "difference"]),
    date: str("YYYY-MM-DD start date"),
    other_date: str("YYYY-MM-DD, for difference"),
    amount: num("Whole number to add; negative subtracts"),
    unit: str("Unit for add", ["days", "weeks", "months", "years"]),
  }, ["operation", "date"]),
  fn("web_search", "Search the web for current information. Returns sources.", { query: str("Search query") }, ["query"]),
  fn("read_webpage", "Fetch and extract the text of a public web page.", { url: str("Page URL") }, ["url"]),
  fn("open_url", "Ask the user to open a URL in a new browser tab.", { url: str("Page URL") }, ["url"]),
  fn("get_weather", "Current weather and 3-day forecast for a place.", { location: str("City name") }, ["location"]),
  fn("convert_currency", "Convert money using published reference rates.", {
    amount: num("Amount"), from: str("ISO code, e.g. USD"), to: str("ISO code, e.g. INR"),
  }, ["amount", "from", "to"]),
  fn("set_timer", "Start a countdown timer.", { minutes: num("Duration in minutes"), label: str("Label") }, ["minutes"]),
  fn("create_task", "Create a to-do item, or a reminder when a time is given.", { title: str("What to do"), ...dueFields }, ["title"]),
  fn("list_tasks", "List timers, reminders and tasks with their ids."),
  fn("update_task", "Edit a reminder or task, or mark it done.", {
    id: str("Task id from list_tasks"), title: str("New title"), ...dueFields,
    done: { type: Type.BOOLEAN, description: "Mark completed" },
  }, ["id"]),
  fn("delete_task", "Delete a timer, reminder or task. The user must approve.", { id: str("Task id") }, ["id"]),
  fn("create_note", "Save a note, draft email or draft message on this device.", { title: str("Title"), body: str("Full text") }, ["title", "body"]),
  fn("list_notes", "List saved notes with ids and previews."),
  fn("read_note", "Read the full text of a note.", { id: str("Note id") }, ["id"]),
  fn("update_note", "Replace a note's title or text. The user must approve.", { id: str("Note id"), title: str("New title"), body: str("New full text") }, ["id"]),
  fn("delete_note", "Delete a note. The user must approve.", { id: str("Note id") }, ["id"]),
];
