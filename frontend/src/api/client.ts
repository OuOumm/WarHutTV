import axios from 'axios';

const apiClient = axios.create({
  baseURL: '/api',
  timeout: 15000,
  // 会话令牌由后端设置为 HttpOnly cookie，JS 永远读不到；同源请求浏览器自动携带，
  // 不再从 JS 附加 Bearer 头。
  withCredentials: true,
});

// 并发 401 时只跳转一次，避免同一 tick 内多个请求重复写 location.href 与重复弹 toast。
let redirecting = false;

// 认证基于 cookie（HttpOnly），客户端无需携带 token 头。
export function handleAuthFailure(): void {
  if (redirecting) return;
  if (window.location.pathname !== '/login') {
    redirecting = true;
    window.location.href = '/login';
  }
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLoginRequest = error.config?.url === '/auth/login';

    // 非登录请求的 401 才跳转
    if (error.response?.status === 401 && !isLoginRequest) {
      handleAuthFailure();
    }
    return Promise.reject(error);
  }
);

export default apiClient;
