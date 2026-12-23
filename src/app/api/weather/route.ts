import { z } from "zod";
import { ApiError, route } from "@/lib/security/api";

export const runtime = "nodejs";

const CODES: Record<number, string> = {
  0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog",
  51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains", 80: "light showers", 81: "showers",
  82: "violent showers", 85: "snow showers", 86: "heavy snow showers", 95: "thunderstorm",
  96: "thunderstorm with hail", 99: "thunderstorm with heavy hail",
};

async function json<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (!res.ok) throw new ApiError(502, `The weather service returned HTTP ${res.status}.`);
  return (await res.json()) as T;
}

export const POST = route("weather", 30, async (req) => {
  const body = z.object({ location: z.string().trim().min(2).max(100) }).safeParse(await req.json().catch(() => null));
  if (!body.success) throw new ApiError(400, "Provide a place name.");
  const geo = await json<{ results?: { name: string; country?: string; admin1?: string; latitude: number; longitude: number }[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(body.data.location)}`,
  );
  const place = geo.results?.[0];
  if (!place) throw new ApiError(404, `No place called "${body.data.location}" was found.`);
  const data = await json<{
    timezone: string;
    current: Record<string, number | string>;
    current_units: Record<string, string>;
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto",
  );
  const c = data.current;
  return {
    place: [place.name, place.admin1, place.country].filter(Boolean).join(", "),
    observed_at: `${c.time} ${data.timezone}`,
    now: {
      conditions: CODES[Number(c.weather_code)] ?? "unknown",
      temperature_c: c.temperature_2m,
      feels_like_c: c.apparent_temperature,
      humidity_percent: c.relative_humidity_2m,
      wind_kmh: c.wind_speed_10m,
    },
    forecast: data.daily.time.map((date, i) => ({
      date,
      conditions: CODES[data.daily.weather_code[i]!] ?? "unknown",
      high_c: data.daily.temperature_2m_max[i],
      low_c: data.daily.temperature_2m_min[i],
      rain_chance_percent: data.daily.precipitation_probability_max[i],
    })),
    attribution: "Weather data by Open-Meteo.com",
  };
});
