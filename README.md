# Ignis Phoenix 3D × World Turtle（炽凰 · 世界龟）

纯代码 WebGL2 实时渲染的 3D 火凤凰与世界龟交互场景（React + TypeScript + Three.js + Vite）。零外部 3D 模型、零外部贴图，所有骨骼、羽毛纹理、仿生飞行动力学与 GLSL 着色器均在浏览器中实时计算生成。

## 核心亮点
- **解剖学程序化建模**：双翼按真实猛禽拆分为肩 / 肘 / 腕三段弧线骨骼，飞羽、覆羽、小翼羽三层按屋瓦式气动倾角排布；
- **Canvas 2D 程序化 4 通道纹理**：内存实时生成颜色、羽枝镂空、羽管凹凸与熔金自发光边缘；
- **仿生飞行动力学**：肩→肘→腕相位延迟波浪拍打、上挥百叶窗式羽片泄风、振翅/悬停/滑翔/定格、振翼热浪与鼠标拂羽交互；
- **SSS 逆光着色器与 6 层光影联动**：基于 `MeshPhysicalMaterial.onBeforeCompile` 注入次表面散射与菲涅尔轮廓高光，一键切换 **炽阳金焰 / 炼狱赤焰 / 苍蓝星焰** 时全场景天空、云层与光照同步联动；
- **三大场景与 8 幕电影运镜**：内置「世界龟（8 幕自动巡游）」「孤峰」「虚空」三种场景，随时可鼠标拖拽接管自由视角。

## 快速本地运行

```bash
# 1. 安装依赖（如遇 esbuild/vite peer 冲突请带 --legacy-peer-deps）
npm install --legacy-peer-deps

# 2. 启动开发服务器（可自定义端口，例如 6632）
npx vite --port=6632 --host=0.0.0.0
```

浏览器打开 `http://localhost:6632/` 即可体验。

## 致谢
- 世界龟 8 幕舞台与 WebGL2 引擎架构参考自开源项目 [crossps/world-turtle-3js](https://github.com/crossps/world-turtle-3js)。
