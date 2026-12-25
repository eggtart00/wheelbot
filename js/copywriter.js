// 小红书爆款转盘Bot笔记文案生成器（纯本地即时生成，支持 4 种风格）

function formatOptionList(items) {
  const shown = items.slice(0, 6).map((it) => `${it.emoji ? it.emoji : '•'}${it.label}`);
  return shown.join(' / ') + (items.length > 6 ? ' 等' : '');
}

export function generateCopyVariants(state, lastResult = null) {
  const titleBase = (state.title || '今日幸运转盘').replace(/[？?！!]+$/g, '');
  const bot = state.botName || '@转盘bot';
  const tags = (state.tags || '#转盘bot #趣味互动 #日常碎片 #选择困难症').trim();
  const optionsText = formatOptionList(state.items || []);
  const resultLine = lastResult
    ? `我刚刚试转抽到了「${lastResult.emoji ? lastResult.emoji + ' ' : ''}${lastResult.label}」！！`
    : '我先试转了一把，准到离谱！！';

  return [
    {
      id: 'interactive',
      name: '🔥 高互动爆款风',
      title: `尊嘟假嘟？截图测测【${titleBase}】✨`,
      body: [
        `又到了纠结时刻？把决定交给今天的转盘bot吧！`,
        ``,
        `🎡 玩法超简单：`,
        `1️⃣ 闭眼深呼吸 3 秒`,
        `2️⃣ 直接截图 / 长按视频暂停`,
        `3️⃣ 看看命运给你指了哪个选项～`,
        ``,
        `本轮备选：${optionsText}`,
        ``,
        `${resultLine}`,
        `快来评论区扣出你的截图结果，看看有没有同频的搭子！`,
        ``,
        tags
      ].join('\n'),
      pinnedComment: `我先来交作业：${lastResult ? `${lastResult.emoji || ''}${lastResult.label}` : '等你们先转！'} 评论区晒图揪同频小伙伴贴贴～`
    },
    {
      id: 'minimal',
      name: '🤍 极简 Bot 风',
      title: `${bot}｜${titleBase}`,
      body: [
        `今日份小决定，交给转盘来替你选。`,
        ``,
        `${state.subtitle || '截图定格你的答案。'}`,
        ``,
        `选项清单：${optionsText}`,
        ``,
        `—`,
        `评论区留下你的结果，作为今天的记录。`,
        ``,
        tags
      ].join('\n'),
      pinnedComment: `接收你的今日结果 ✨ 想要什么主题的转盘，可以在这条底下点菜～`
    },
    {
      id: 'healing',
      name: '🍀 治愈系碎片风',
      title: `把今天的未知，交给你抽中的这一签 💌`,
      body: [
        `生活偶尔需要一点随机的小惊喜呀～`,
        `如果现在不知道该怎么选，就来转一次「${titleBase}」吧。`,
        ``,
        `不管指针停在哪里，都是今天刚刚好的安排 🌈`,
        `${resultLine}`,
        ``,
        `✨ 截图接住你的专属答案`,
        `记得在评论区打个卡，祝看到这篇笔记的你今天顺顺利利！`,
        ``,
        tags
      ].join('\n'),
      pinnedComment: `看到这里的宝子，今天一定会有好事发生 🍀 留个结果接好运吧！`
    },
    {
      id: 'lottery',
      name: '🎁 宠粉福利抽奖风',
      title: `宠粉时间！${titleBase} 截图领福利🎁`,
      body: [
        `谢谢大家一直以来的喜欢，今天准备了超好玩的「${titleBase}」互动福利！`,
        ``,
        `📌 参与方式：`,
        `① 点赞 + 关注 ${bot}`,
        `② 对着转盘截图 / 暂停`,
        `③ 把截图发在评论区就可以参与啦`,
        ``,
        `本轮奖池：${optionsText}`,
        ``,
        `公平随机，纯粹图个开心，快叫上你的朋友一起来试试手气吧！`,
        ``,
        tags
      ].join('\n'),
      pinnedComment: `活动说明：评论区晒图即可参与互动，祝大家一发入魂欧气满满！✨`
    }
  ];
}
