import axios from 'axios'

export const API_BASE = import.meta.env.VITE_API_BASE || '/api'

export const apiClient = axios.create({
  baseURL: API_BASE,
  timeout: 15000,
})

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
      return Promise.reject(error)
    }
    const detail = error.response?.data?.detail
    const message = !error.response
      ? `Unable to reach the server at ${API_BASE}`
      : typeof detail === 'string'
        ? detail
        : error.message || 'Request failed'
    return Promise.reject(new Error(message))
  }
)
