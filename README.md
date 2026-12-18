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

## 模型排位

选择「模型排位」可查看实测总榜、点击参赛策略查看交手记录，或导出带种子的逐局 CSV。总榜默认展示全部 13 份内置策略。GPT-6.3 Astra 终极版是本项目对 Summit 参赛脚本的命名，可以与原版分别参赛。取消勾选可以查看原先 12 个选手之间的成绩。

「自建循环赛」可选全部内置策略加导入项，或只选当前阵容中的 AI。每个参赛条目派一辆车，使用对战页的地图大小和道具开关。默认每对 24 张图，每张互换出生位共两局。每局重新启动脚本。分数按胜 3、平 1、负 0 累计，同分先看同分组内积分，再看胜场，仍同分则并列。实时积分榜包含的场次可能不等，以完赛结果为准。

单局不限时。只有同帧全灭记平。若双方一直在局部区域内重复走位且补给状态未变，整组两局作废，替换地图并交换出生位重赛。判据为两车均未远离各自锚点 125 单位，32 单位分区的同一位置组合累计出现 384 次，持有的道具与弹数不变。开启道具时还需两个箱子均已出现且编号不变。该判据是近似检测，可能触发于长时间对峙。

排位赛可以暂停或停止。完整换边组会定期保存在当前浏览器，纯内置阵容可续赛。自定义脚本只留在页面内存中。仅导出赛果，不导出策略源码。
