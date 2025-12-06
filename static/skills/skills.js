export const heroes = [
  {
    key: 'smoke',
    name: '烟雾先锋',
    role: '控场',
    ability: {
      name: '烟雾弹',
      type: 'smoke',
      uses: 1,
      desc: '投掷一枚一次性烟雾弹，持续约7秒，遮挡视野 (Q)'
    }
  },
  {
    key: 'shield',
    name: '护盾专家',
    role: '防守',
    ability: {
      name: '能量护盾',
      type: 'shield',
      uses: 1,
      desc: '在前方部署一面临时护盾，可阻挡子弹与移动，持续约8秒 (Q)'
    }
  },
  {
    key: 'medic',
    name: '战地医师',
    role: '支援',
    ability: {
      name: '紧急医疗',
      type: 'heal',
      uses: 1,
      desc: '立即回复 40 生命值，并释放可见治疗脉冲 (Q)'
    }
  }
];
