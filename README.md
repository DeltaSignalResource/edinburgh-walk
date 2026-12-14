# 爱丁堡老城漫步 · Edinburgh Old Town Walk

**▶ 在线游玩：https://deltasignalresource.github.io/edinburgh-walk/**

在浏览器里走进雨后的爱丁堡老城，从韦弗利桥（Waverley Bridge）走上 Cockburn Street，穿过窄巷石阶，一直走到圣吉尔斯大教堂和皇家一英里。Mac 上用 Safari 或 Chrome 打开就能玩，支持 Xbox 手柄。

场景来自 [w1379/Edinburgh-Through-the-Lens](https://github.com/w1379/Edinburgh-Through-the-Lens)。那是一个用 Blender 和 Python 程序化重建的老城街区，这里把它改编成了可以实时走动的网页版。

**两个版本**

- **高精度版（默认）**：约 1700 万个三角形，2048px 贴图，首次加载约 140 MB。Apple Silicon 的 Mac 都能流畅运行
- **轻量版**：约 570 万个三角形，1024px 贴图，约 60 MB。适合较旧的电脑，地址后面加 `?lite`：https://deltasignalresource.github.io/edinburgh-walk/?lite

## 操作

| | 🎮 Xbox 手柄 | ⌨️ 键盘鼠标 |
| --- | --- | --- |
| 走路 / 看 | 左摇杆 / 右摇杆 | W A S D / 鼠标 |
| 疾跑 | 按一下左摇杆（L3），松开摇杆就恢复走路 | 按住 Shift |
| 跳 | A | Space |
| 飞行模式（可上屋顶、穿墙） | Y，飞行时 A/B 升降 | F，飞行时 Space/C 升降 |
| 切换 14 个原作摄影机位 | LB / RB（或十字键左右） | Q / E，R 回到当前机位 |
| 长焦 | 按住 LT | 按住 Z，滚轮调视角 |
| 隐藏界面（拍照） | X 或 View 键 | H |
| 配乐开关 | B（步行时） | M |
| 画质 | 十字键上 / 下 | 1 / 2 / 3 |
| 暂停 | ≡（Menu） | Esc |

手柄连接：在 Mac 的「系统设置 → 蓝牙」里配对 Xbox 手柄。打开页面后，随便按一个键，网页就能识别手柄。

## 和原作的区别

- **实时渲染**：原作的照片和短片是用 Blender Cycles 离线渲染的。这里是 WebGL 实时渲染，光影和细节都简化了。
- **网格简化**：原始场景约 3500 万个三角形（含实例）。高精度版逐个物体简化，误差不超过物体尺寸的 0.2%，且最多 3 厘米；路面标线和招牌字不简化。车站和花园主要是从桥上远看，简化得多一些。最终约 1700 万个三角形，压缩后约 100 MB。轻量版整体简化到约 570 万个，约 41 MB。
- **材质**：原作的 Cycles 程序化材质换成了平均颜色，加上 Poly Haven 扫描贴图的世界坐标三平面贴图（triplanar）。每块石头的色差和风化程度烘焙进了顶点色。湿路面单独调暗、调亮了反光。
- **行人和车辆**定格在原作动画的第一帧。
- **能走的范围**就是原作建模的那段路线。远处的楼多半只有轮廓，飞出去会看到布景板的背面。
- 有两个原作机位（拱廊、回望新城）原本贴着一面矮墙。传送过去时会自动穿过这面墙，好让视线和原照片一致。

## 目录

```
index.html, main.js       游戏页面与打包后的脚本（three.js r187、three-mesh-bvh、N8AO）
assets-hd/, tex2k/         高精度版的街区模型与 2048px 贴图（默认加载）
assets/, tex/              轻量版的街区模型、1024px 贴图，以及两版共用的碰撞网格 collision.glb
sky.hdr                    阴天天空（Poly Haven · Kloofendal Overcast Pure Sky）
audio/                     原作配乐混音《The Flowers of Edinburgh》
spots.json                 原作 14 个印相机位
dev/                       重新生成上面这些文件的脚本
```

## 自己重新生成

需要 Python 3.13、Node 20+，以及原仓库的克隆。

```bash
git clone https://github.com/w1379/Edinburgh-Through-the-Lens
python -m venv venv && venv/bin/pip install -r Edinburgh-Through-the-Lens/requirements.txt bpy==5.2.5
cd Edinburgh-Through-the-Lens && ../venv/bin/python tools/assets.py fetch && ../venv/bin/python tools/build.py prepare --jobs 2 && cd ..
cd dev && npm install
../venv/bin/python tools/game_build.py ../Edinburgh-Through-the-Lens build   # 组装场景，导出各分区 GLB
../venv/bin/python tools/prep_textures.py ../Edinburgh-Through-the-Lens ..        # 1024px 贴图与天空 → ../tex, ../sky.hdr
../venv/bin/python tools/prep_textures.py ../Edinburgh-Through-the-Lens .. 2048   # 2048px 贴图 → ../tex2k
./tools/pack.sh                                                                  # 轻量版 + 碰撞网格 → ../assets
./tools/pack_hd.sh                                                               # 高精度版 → ../assets-hd
npx esbuild src/main.js --bundle --format=esm --minify --outfile=../main.js
```


## 许可与署名

- **场景模型**改编自 *Edinburgh Through the Lens* — w1379，https://github.com/w1379/Edinburgh-Through-the-Lens ，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。**修改**：网格经过简化与量化压缩，材质替换为实时近似，行人和车辆定格在第一帧，并转换为 glTF。本仓库中的 `assets/*.glb` 按同一许可（CC BY 4.0）提供。
- **配乐**：`audio/flowers-of-edinburgh.mp3` 由原作最终混音 *Edinburgh - Film Mix* 转码为 MP3，© w1379，采用 CC BY 4.0。原曲为传统苏格兰曲调，器乐采样来自 Versilian Studios VCSL / VSCO 2 CE（CC0）。
- **机位文字**：`spots.json` 中的标题与短句摘自原作 `Edinburgh/Manifest.json`。原作代码与文档采用 MIT 许可，版权声明见 [LICENSES/Edinburgh-Through-the-Lens-MIT.txt](LICENSES/Edinburgh-Through-the-Lens-MIT.txt)。
- **地图**：© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL 1.0。
- **高程**：Scottish Public Sector LiDAR (Phase 5)。Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/)。坐标转换使用 OSTN15，Contains OS data © Crown copyright and database right。
- **贴图与天空**：[Poly Haven](https://polyhaven.com/)，CC0。
- **招牌字形**由 SIL Open Font License 1.1 字体（Pacifico、Cinzel、EB Garamond、Lato、Oswald）生成为三维网格。
- 完整的第三方清单见原作的 [THIRD_PARTY.md](https://github.com/w1379/Edinburgh-Through-the-Lens/blob/main/THIRD_PARTY.md)。
- 本仓库的游戏代码与脚本（`main.js`、`dev/`）采用 [MIT](LICENSE)。
- 本作与原作者无关，原作者没有为本改编背书。

---

*English.* A walkable, real-time WebGL adaptation of [w1379/Edinburgh-Through-the-Lens](https://github.com/w1379/Edinburgh-Through-the-Lens). It covers Edinburgh's Old Town from Waverley Bridge up to the Royal Mile after rain. You can play with a keyboard and mouse or an Xbox controller (Gamepad API), and LB/RB jumps between the original 14 photo positions. The scene models are adapted under CC BY 4.0: simplified, recompressed and re-materialised for real-time use. Map © OpenStreetMap contributors (ODbL); elevation from Scottish Public Sector LiDAR (OGL v3.0); textures and sky from Poly Haven (CC0). The game code is MIT licensed.
