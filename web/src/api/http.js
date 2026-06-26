import axios from 'axios'

// 统一 axios 实例。baseURL 留空，路径自带 /newapi 或 /app-api 前缀，
// dev 由 vite proxy 转发，生产同源直达后端。
const http = axios.create({
  timeout: 30000,
})

// 响应拦截：new-api 统一返回 {success, message, data}，这里不强行解包，
// 由各 api 函数决定，但对 success=false 抛出可读错误。
http.interceptors.response.use(
  (resp) => resp,
  (error) => {
    const msg =
      error.response?.data?.message ||
      error.message ||
      '请求失败'
    error.friendlyMessage = msg
    return Promise.reject(error)
  },
)

export default http
