import axios from "axios";

const api = axios.create({ baseURL: "/api" });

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
