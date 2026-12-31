import axios from "axios";

// In dev, Vite's proxy forwards relative "/api" to the local server. In
// production the frontend and API are deployed separately, so VITE_API_URL
// must point at the deployed API's full origin (e.g. https://foo.onrender.com/api).
const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || "/api" });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export function apiErrorMessage(err) {
  const data = err?.response?.data;
  if (!data) return "Something went wrong talking to the server.";
  if (typeof data.error === "string") return data.error;
  if (data.error?.fieldErrors) {
    return Object.values(data.error.fieldErrors).flat().join(", ") || "Invalid input.";
  }
  return "Something went wrong.";
}

export default api;
