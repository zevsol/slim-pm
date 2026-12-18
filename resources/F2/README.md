# slim-pm · F2 v0.1

解压后打开 preview.html，查看图标和浏览器标签页。页面内两列使用固定配色的 PNG，标签页使用可随系统配色切换的 favicon.svg。favicon.ico 是固定配色的备用文件。

将 favicon.svg 和 favicon.ico 放到网站静态资源根目录，在 head 内加入以下两行。部署在子路径时请调整 href。

```html
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/svg+xml" href="/favicon.svg" sizes="any">
```

主标志使用 logo.svg。logo-1024.png 为方形透明背景导出图。
