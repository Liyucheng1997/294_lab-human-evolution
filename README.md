# 人类的进化 · 3D 互动之旅

当前版本：**2.0.0**。 [在线体验](https://liyucheng1997.github.io/294_lab-human-evolution/) · [更新记录](CHANGELOG.md)

从 38 亿年前的早期生命证据到智人，通过 15 个可交互的 Three.js 场景展示生命演化主干上的关键节点。

## 特性

- 15 个程序化 3D 生物与 15 套时代场景，全部由代码生成，不依赖外部模型文件
- “生命之流”过场：生物化作 12 万粒光，汇成 DNA 双螺旋，再凝聚成下一个物种
- 放样曲面雕刻、骨骼蒙皮、约 10 万根毛发丝，以及多分辨率面部/手足细节
- 体积光、水下焦散、景深、皮肤次表面散射与真实环境反射
- 拖拽旋转、滚轮缩放、键盘导航与自动播放
- 随骨骼移动的解剖结构热点，以及按同源类别着色的骨骼透视
- 二分裂、光合作用、内共生、游泳、爬行、捕食、双足行走、打制石器和投矛等行为
- 随缩放更新的焦平面比例尺与演化特征说明
- Web Worker 异步网格生成、模型缓存和相邻阶段预取
- 对数时间轴、地球年压缩日历和人族脑容量对比
- 可交互的生命谱系树
- 移动端响应式布局
- 科学证据、不确定性说明与权威参考来源

## 本地运行

```bash
npm install
npm run dev
```

打开 Vite 输出的本地地址即可。

## 构建

```bash
npm run build
```

## 技术栈

- TypeScript
- Three.js
- Vite
- Cloudflare Workers / OpenAI Sites

## 科学范围

页面展示的是经科学简化的一条演化主干路径，不是通往人类的线性阶梯。3D 生物为了解释特征而制作的概念复原，不是按比例的化石扫描。早期生命、真核细胞起源和部分人族分类仍在持续研究中。

## 主要参考

- [Smithsonian Human Origins Program](https://humanorigins.si.edu/education/introduction-human-evolution)
- [NASA Astrobiology](https://astrobiology.nasa.gov/education/alp/first-cells-arise/)
- [Nature: The emerging view on the origin and early evolution of eukaryotic cells](https://www.nature.com/articles/s41586-024-07677-6)
- [Natural History Museum: The origin of life on Earth](https://www.nhm.ac.uk/discover/origin-of-life-on-earth.html)


## 交互

- 时间轴、章节按钮、左右方向键切换阶段；Home / End 跳到首站 / 末站。
- 右侧行为按钮播放本站动作；再次点击循环动作可停止。
- “透视”查看细胞内部结构或脊椎动物骨架，同一种颜色对应同源结构。
- 拖动旋转、滚轮缩放，“复位”恢复本站视角；窄屏可收起说明面板扩大观察区域。
- 首次访问精细模型需等待网格生成，重访时复用缓存。比例尺表示焦平面尺寸，场景配景和辅助展示物不一定使用相同尺度。

## 代码结构

- `src/three/cine.ts`：后期管线（体积光、焦散、雾、遮蔽、景深、调色）
- `src/three/stream.ts`：阶段切换的粒子过场
- `src/three/sculpt/`：有符号距离场雕刻、网格化与蒙皮
- `src/three/creatures/`：主角与配角生物
- `src/three/env/`：各时代环境与植物工具

开发时在地址后加 `?bare` 可跳过环境，快速检查生物造型。

## 验证

`npm run build` 执行 TypeScript 检查、Vite 客户端与模型生成 Worker 打包，并构建服务端入口。

## GitHub Pages

推送到 `main` 后，GitHub Actions 自动执行 `npm install` 和 `npm run build:pages`，将静态站点部署到 GitHub Pages。部署时自动设置仓库路径和分享图片地址。依赖安装保留跨平台可选依赖的解析，以兼容 Windows 开发环境和 Linux 构建环境。
