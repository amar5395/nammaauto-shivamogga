const TOKEN_KEY = 'nammaauto_token';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearStoredToken() {
  setStoredToken('');
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function extractErrorMessage(data, fallback) {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.detail)) {
    return data.detail
      .map((item) => {
        const loc = Array.isArray(item.loc) ? item.loc.slice(1).join('.') : '';
        return loc ? `${loc}: ${item.msg}` : item.msg;
      })
      .join(', ');
  }
  if (data.message) return data.message;
  if (data.error) return data.error;
  return fallback;
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, headers = {}, isFormData = false, raw = false } = options;
  const token = getStoredToken();
  const reqHeaders = { ...headers };

  if (token && !reqHeaders.Authorization) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }

  let fetchBody = body;
  if (body !== undefined && body !== null && !isFormData && !(body instanceof FormData)) {
    if (!reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    fetchBody = typeof body === 'string' ? body : JSON.stringify(body);
  }

  const res = await fetch(path, {
    method,
    headers: reqHeaders,
    body: method === 'GET' || method === 'HEAD' ? undefined : fetchBody,
    credentials: 'include',
  });

  if (raw) {
    if (!res.ok) {
      let data = null;
      try {
        data = await res.json();
      } catch {
        // ignore
      }
      throw new ApiError(extractErrorMessage(data, `Request failed (${res.status})`), res.status, data);
    }
    return res;
  }

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  } else {
    data = await res.text().catch(() => null);
  }

  if (!res.ok) {
    throw new ApiError(extractErrorMessage(data, `Request failed (${res.status})`), res.status, data);
  }

  return data;
}

export const api = {
  get: (path, options) => apiRequest(path, { ...options, method: 'GET' }),
  post: (path, body, options) => apiRequest(path, { ...options, method: 'POST', body }),
  patch: (path, body, options) => apiRequest(path, { ...options, method: 'PATCH', body }),
  put: (path, body, options) => apiRequest(path, { ...options, method: 'PUT', body }),
  del: (path, options) => apiRequest(path, { ...options, method: 'DELETE' }),
  upload: (path, formData, options) =>
    apiRequest(path, {
      ...options,
      method: 'POST',
      body: formData,
      isFormData: true,
    }),
  download: async (path, filename) => {
    const res = await apiRequest(path, { method: 'GET', raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return blob;
  },
  fetchBlobUrl: async (path) => {
    const res = await apiRequest(path, { method: 'GET', raw: true });
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },
};

export function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      qs.set(k, String(v));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export default api;
