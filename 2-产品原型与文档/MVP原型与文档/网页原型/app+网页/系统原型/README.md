# Vue 3 + Vite

This template should help get you started developing with Vue 3 in Vite. The template uses Vue 3 `<script setup>` SFCs, check out the [script setup docs](https://v3.vuejs.org/api/sfc-script-setup.html#sfc-script-setup) to learn more.

Learn more about IDE Support for Vue in the [Vue Docs Scaling up Guide](https://vuejs.org/guide/scaling-up/tooling.html#ide-support).

## 本地 BVH 预览与动作过渡

在 Windows 运行 `npm run dev -- --port 5174`，会先检查并启动 `backend/server.ps1`，再启动网页。`npm run preview` 使用同样的启动检查。

动作服务默认使用 8010 端口，提供 `backend/bvh` 中的真实 BVH 文件及原有补帧算法。网页通过同源的 `/bvh/` 和 `/api/blendChain` 代理访问，局域网打开原型时也不会误连访问者自己的 localhost。不要只复制前端目录而遗漏 `backend/bvh` 和 `backend/bin`。

已有动作服务时会复用；本次自动启动的动作服务由网页启动进程管理。启动日志在 `backend/motion-backend.log`。

BVH 工作台通过同源的 /api/refine-bvh 运行 CPU 精修。开发服务器和 Vite 预览会读取项目相邻的「动作生成/代码服务/bvh_refine_1112」，也可以通过 BVH_REFINE_DIR 和 BVH_REFINE_PYTHON 指定工具目录及 Python 解释器。Python 需要安装精修工具的 requirements.txt。自动精修支持 G1 Moves 51 关节人体 BVH，其他 BVH 可继续手动评估和裁剪。

## 真实动作生成服务

5174 的视频动作入口通过本机 MediaPipe Pose 提取单人体姿态并生成 G1 Moves 格式的人体 BVH。请为运行视频的 Python 安装 mediapipe、opencv-python、numpy 和 scipy。将 [官方 Pose Landmarker Full 权重](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task) 放在 backend/runtime/pose_landmarker_full.task，或在 .env.local 设置 MOTION_VIDEO_MODEL。可以用 MOTION_VIDEO_PYTHON 指定解释器，用 MOTION_VIDEO_PACKAGES 指定额外依赖目录。MOTION_CODE_DIR 指向包含 bvh_refine_1112、Kimodo-BDCA-1109 和 InfiniteDance_1203 的代码服务目录。

Kimodo 和 InfiniteDance 由 Linux GPU 主机执行。先按两个上游项目的说明准备模型和权重，再在具备 fastapi、uvicorn、python-multipart、numpy 和 scipy 的环境运行服务。模型环境的解释器分别通过 MOTION_KIMODO_PYTHON 与 INFINITEDANCE_PYTHON 指定。

```sh
cd backend
export MOTION_CODE_DIR=/path/to/code-services
python -m uvicorn gpuMotionWorker:app --host 127.0.0.1 --port 8060
```

在 5174 的 .env.local 中配置 MOTION_KIMODO_ENDPOINT 和 MOTION_INFINITEDANCE_ENDPOINT，分别指向可访问的 /kimodo 和 /infinitedance。跨主机可通过已有的反向代理或 SSH 转发访问。若服务端设置 MOTION_WORKER_TOKEN，客户端按服务设置相同的 MOTION_KIMODO_TOKEN 或 MOTION_INFINITEDANCE_TOKEN。图文关键帧还需 GEM-X，通过 MOTION_GEM_INFER、MOTION_GEM_CONVERT 指定运行入口，通过 MOTION_GEM_SOMA_ASSETS、MOTION_GEM_DETECTOR、MOTION_GEM_BODY_CHECKPOINT 指定资源。InfiniteDance 使用选中的音频片段、舞种和转身修正参数，输出一个人体动作候选。视频提取保留身体主要关节的动作，手指使用模板姿态。

音乐生成页按 MEGADance 的 16 个舞种提交，单次可选 1 秒至 10 分钟。真实推理需将 `MOTION_MEGADANCE_ENDPOINT` 指向兼容服务，可通过 `MOTION_MEGADANCE_TOKEN` 配置认证。服务接收包含 `input` 和 `media` 的表单，其中 `input.parameters` 包含 `musicModel: 'megadance'` 和原始舞种标签，`input.music` 给出选段的起止时间。服务返回包含一条人体 BVH 的 `candidates` 数组。InfiniteDance 接口继续支持原有舞种和转身修正参数。

未配置相应生成服务时，页面使用预置 BVH，支持预览、评估、裁剪和入库。生成记录、草稿和已入库动作均保留演示标记。
