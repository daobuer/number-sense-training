/* Vite 配置使用 ESM 格式；defineConfig 提供类型检查和编辑器自动补全。 */
import { defineConfig } from 'vite';

/*
 * 纯静态应用的开发与构建配置。
 * 运行端口完全来自沙箱注入的 DEPLOY_RUN_PORT，不在业务代码中写死预览端口。
 */
export default defineConfig({
  server: {
    /* 监听所有网卡，使公网预览域名能够访问开发服务器。 */
    host: '0.0.0.0',
    /* 沙箱启动脚本会先注入端口；不设置固定回退值，避免与其他预览冲突。 */
    port: Number(process.env.DEPLOY_RUN_PORT),
    /* 沙箱代理终止 HTTPS，浏览器侧固定走 443 和 wss。 */
    hmr: {
      port: 6000,
      clientPort: 443,
      path: '/hot/vite-hmr',
      protocol: 'wss',
    },
  },
  build: {
    /* 输出最高使用 ES2019 语法，满足用户指定的旧环境兼容要求。 */
    target: 'es2019',
  },
});
