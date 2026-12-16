# CalcLab 计算器 · V0.7.0

面向 iPhone 的本地优先 PWA 计算器，兼容 PC。使用 GitHub Pages 发布。

- iPhone Safari 打开正式网址，分享 → 添加到主屏幕 → 作为网页 App 打开。
- 基础/科学计算、公式块编辑、实时结果、日期和指标工具。
- 历史使用 IndexedDB，最多 1000 条，可清除。无飞书同步、无远程计算记录上传。
- 其余金融、换算、自定义工具仍为占位。
- iPhone 真机安装及离线行为需要实机验证。

## 开发与发布

本地预览：`python3 -m http.server 8080`。GitHub Actions 在 Chromium、WebKit 中测试计算、布局、历史和 Chromium 离线功能；通过后才发布静态页面。首次须将仓库 Settings → Pages → Source 设置为 GitHub Actions。后续使用固定网址。

## V0.7.1
- iPhone 单屏底部吸附、安全区域独立计算、缩短底部导航。
- 首页历史靠右并按时间顺序展示，最近一条靠近计算区。
- 增加模拟刘海与底部安全区的移动端几何回归测试；真实 iPhone 仍需实机验收。
