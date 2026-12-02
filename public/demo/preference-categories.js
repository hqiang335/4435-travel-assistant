export const preferenceCategories=[
  {id:'interest',label:'兴趣',key:'interest',options:[['人文历史','人文历史'],['自然风景','自然风景'],['城市漫步','城市漫步'],['亲子体验','亲子体验']]},
  {id:'taste',label:'口味',key:'taste',options:[['当地特色','当地特色'],['能吃辣','能吃辣'],['清淡少油','清淡少油']]},
  {id:'avoid',label:'忌口',key:'exclude_food',options:[['不吃辣','不吃辣'],['不吃海鲜','不吃海鲜'],['素食','素食']]},
  {id:'spending',label:'消费',key:'preference',options:[['经济实惠','经济实惠'],['消费适中','消费适中'],['预算宽松','预算宽松']]},
  {id:'pace',label:'节奏',key:'pace',options:[['轻松慢游','relaxed'],['适中节奏','moderate'],['多看几站','packed']]}
];
export const manualPreferenceKeys=new Set(preferenceCategories.map(c=>c.key));
