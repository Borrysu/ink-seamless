# igloo.inc 技術研究筆記（只學手法，未複製任何程式碼、shader、模型、貼圖、字型、文案）

來源：公開頁面 HTML 與其公開載入的 JS bundle 的結構（grep 套件特徵與資源名稱，沒有抄實作）。

## 觀察到的事實
- Vite 打包的單頁應用，index 只是殼，真正的 3D 在動態載入的 `App3D-*.js`（約 1.4MB）。
- 渲染：Three.js（bundle 內 REVISION = 165），自訂 ShaderMaterial（約 18 處）、WebGLRenderTarget、EffectComposer、RenderPass、SMAA/FXAA。
- 資源載入：GLTFLoader + DRACOLoader（.drc 壓縮網格）+ KTX2Loader（.ktx2 壓縮貼圖），另有 .exr 環境貼圖。
- 大量使用 Points 與 InstancedMesh（粒子與重複幾何）；uniform 命名大量出現 uProgress，表示各場景由「進度」值驅動。
- 鏡頭：用 CatmullRomCurve3 / getPointAt，依進度沿曲線取位置（一條連續相機路徑）。
- 動畫與捲動：GSAP（含 ScrollTrigger 註冊）。頁面本身 `overflow:hidden; touch-action:none`，
  自己接 wheel / touch 事件算出捲動進度（沒有原生捲動、沒有用 Lenis），再餵給 3D 場景。
- 字型是 IBM Plex Mono，文字用資料貼圖（datatexture）在 3D 內繪製。
- 場景切換不換頁：同一個 WebGL 場景、同一個鏡頭，靠進度值切換各區塊的顯隱與材質參數，
  區塊之間用鏡頭穿越加模糊／煙霧／噪聲貼圖遮罩帶過。

## 白話結論
一個全螢幕 canvas，一條相機曲線，捲動量換成 0 到 1 的進度，鏡頭沿曲線走；
每個場景只是曲線上的一段，場景物件都放在世界座標裡，所以沒有「切頁」。轉場靠穿越物件加遮罩。

## 我這版的對應做法（原創實作）
| igloo.inc 手法 | 我這版 |
| --- | --- |
| Three.js 全螢幕 canvas | Three.js |
| 進度驅動一條 CatmullRom 相機曲線 | 同類做法：CatmullRomCurve3 + getPointAt，lookAt 取前方一小段 |
| GSAP + ScrollTrigger | GSAP ScrollTrigger 取得捲動進度，gsap ticker 驅動渲染 |
| 自刻 wheel/touch | 改用 Lenis 做平滑捲動（原生捲動，手機較穩） |
| 粒子 Points + 自訂 shader | GPU 粒子（頂點 shader 算位置）畫進半解析度密度場 |
| 後處理 | 自寫合成 pass：密度場門檻化做 metaball 融合，梯度算高光，宣紙噪點底 |
| 穿越轉場 | 沿路徑的墨環（gate 粒子）加噪聲邊緣的墨液全螢幕遮罩 |
| DRACO/KTX2 模型貼圖 | 不需要，全部程式生成，零外部素材 |

## 使用的公開開源套件
- three（MIT）、gsap（含 ScrollTrigger，GSAP 標準免費授權）、lenis（MIT）、vite（MIT，只用來打包）
