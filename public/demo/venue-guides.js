const verifiedOn = '2026-11-12';

const venues = {
    B001C8SBG2: {
        city: '成都', name: '成都博物馆', scope: '天府广场馆 · 常规个人参观',
        rules: '门票预约以成都博物馆官方微信公众号为准。馆方参观指南可查开放与入馆说明；特展与特殊人群按馆方公告。',
        url: 'https://www.cdmuseum.com/zhinan/', linkLabel: '查看官方参观指南',
        mobileFallback: '手机打不开网页时，在微信搜索「成都博物馆」官方公众号，通过其菜单预约与查看入馆须知。',
    },
    B0FFFVDDR5: {
        city: '成都', name: '成都武侯祠博物馆文物区', scope: '文物区 · 常规个人票',
        rules: '文物区通过官方渠道实名预约购票，按票面时段入馆。学生优惠、免票及节庆安排按票务须知。',
        url: 'https://whpww.cdwuhouci.cn/login', linkLabel: '打开官方票务',
    },
    B0I15SU50Z: {
        city: '杭州', name: '浙江省博物馆之江馆区', scope: '之江馆区 · 常规个人参观',
        rules: '常规个人参观免预约，持身份证原件核验入馆。团队与需单独预约的特展请查看馆方对应通知。',
        url: 'https://zjpc.zjmuseum.com.cn/museum/', linkLabel: '打开官方参观入口',
    },
};

export function venueGuide(place, city) {
    const id = place.provider_id || place.providerId;
    const venue = Object.hasOwn(venues, id) ? venues[id] : null;
    return venue?.city === String(city).replace(/市$/, '') ? { ...venue, verifiedOn } : null;
}
