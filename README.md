# 多 AI 坦克擂台

浏览器里运行的坦克对战。可从菜单加入模型编写的策略，或导入自己的 JS、MJS、JSON 文件。每种策略可控制多辆同队坦克。参赛车辆较多时迷宫会扩大，实际运行速度取决于设备和策略复杂度。

取消勾选「地图大小」下的「自动调整」即可输入列数和行数。若格子不足以让每辆车独立出生，擂台会扩大地图并显示实际尺寸。

点「我来驾驶」可亲自上场。手机用左摇杆移动，右摇杆瞄准并开火。电脑用 WASD 或方向键移动，Q/E 转炮口，空格开火，F 使用道具，R 引爆破片弹。

点击战场或「全屏」可放大画面。全屏顶栏能开始、暂停、继续或调整速度，玩家也可继续操控自己的坦克。

参赛策略在当前浏览器内运行。导入的文件和对战记录留在当前页面。

## 部署

这是静态网页。在 GitHub Pages 选择从默认分支的根目录发布，即可部署本目录。网站入口是 `index.html`，无需构建。

游戏引擎和地图生成器源自 TOKRACE 的 MIT 许可版本。许可见 [LICENSE-TOKRACE.txt](LICENSE-TOKRACE.txt)。

## 品牌图标

图标用于识别生成参赛脚本的模型，各品牌标志归其权利人所有。

[OpenAI](https://openai.com/favicon.svg) · [Gemini](https://www.gstatic.com/images/branding/productlogos/gemini_2025_round/v1/web-64dp/logo_gemini_2025_round_color_1x_web_64dp.png) · [Claude](https://claude.com/icon.png) · [DeepSeek](https://www.deepseek.com/favicon.ico) · [豆包](https://lf-flow-web-cdn.doubao.com/obj/flow-doubao/doubao/doubao_avatar_red_favicon_v2.png) · [Qwen](https://qwen.ai/favicon.ico) · [Kimi](https://www.kimi.com/favicon.ico) · [MiniMax](https://www.minimax.io/favicon.ico)

[智谱](https://z-cdn.chatglm.cn/z-blog/z-icon.svg) · [腾讯混元](https://cdn-front.hy.tencent.com/favicon.png) · [阶跃星辰](https://www.stepfun.com/step_favicon.svg)
