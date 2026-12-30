import { createRequire } from 'node:module';
import { dirname } from 'node:path';

const docs = createRequire(new URL('../../../../docs/package.json', import.meta.url));
const vitepress = createRequire(docs.resolve('vitepress'));
const repo = 'https://github.com/nhyxb/kimi-code-nxrust';
const official = 'https://moonshotai.github.io/kimi-code/zh/';

export default {
  vite: {
    resolve: { alias: { vue: dirname(vitepress.resolve('vue/package.json')).replaceAll('\\', '/') } },
  },
  lang: 'zh-CN',
  title: 'Kimi Code nxrust',
  description: 'Windows Rust 桌面版使用指南',
  base: '/kimi-code-nxrust/',
  themeConfig: {
    nav: [
      { text: '下载 WinRS', link: `${repo}/releases/latest` },
      { text: 'Kimi Code 官方文档', link: official },
    ],
    socialLinks: [{ icon: 'github', link: repo }],
    sidebar: [
      { text: '指南首页', link: '/' },
      { text: '安装', link: '/install' },
      { text: '连接 WSL', link: '/wsl' },
      { text: '主题工坊', link: '/themes' },
      { text: 'Kimi 娘', link: '/companion' },
      { text: '自动审批', link: '/approval' },
      { text: '子智能体', link: '/subagents' },
      { text: '内置浏览器', link: '/browser' },
      { text: '上游同步机制', link: '/upstream' },
    ],
    outline: { label: '本页内容' },
    docFooter: { prev: '上一页', next: '下一页' },
    sidebarMenuLabel: '目录',
    returnToTopLabel: '回到顶部',
    editLink: { pattern: `${repo}/edit/main/apps/desktop-win-rs/guide/:path`, text: '在 GitHub 上编辑本页' },
  },
};
