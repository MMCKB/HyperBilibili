export interface LiveTagOption {
    id: string;
    name: string;
    parentAreaId: number;
    areaId: number;
}

export const LIVE_TAGS_STORAGE_KEY = "live_selected_tags";

// PiliPlus 直播页顶部的常用标签（纯文字，不请求标签图片）
export const LIVE_TAG_OPTIONS: LiveTagOption[] = [
    { id: "0_0", name: "推荐", parentAreaId: 0, areaId: 0 },
    { id: "9_0", name: "虚拟主播", parentAreaId: 9, areaId: 0 },
    { id: "14_0", name: "聊天室", parentAreaId: 14, areaId: 0 },
    { id: "1_145", name: "颜值", parentAreaId: 1, areaId: 145 },
    { id: "1_0", name: "娱乐", parentAreaId: 1, areaId: 0 },
    { id: "2_86", name: "英雄联盟", parentAreaId: 2, areaId: 86 },
    { id: "3_35", name: "王者荣耀", parentAreaId: 3, areaId: 35 },
    { id: "5_0", name: "电台", parentAreaId: 5, areaId: 0 },
    { id: "2_89", name: "CS2", parentAreaId: 2, areaId: 89 },
    { id: "15_0", name: "互动玩法", parentAreaId: 15, areaId: 0 },
    { id: "6_0", name: "单机游戏", parentAreaId: 6, areaId: 0 },
    { id: "1_21", name: "视频唱见", parentAreaId: 1, areaId: 21 },
    { id: "301_301000", name: "帮我玩", parentAreaId: 301, areaId: 301000 },
    { id: "1_1013", name: "团播", parentAreaId: 1, areaId: 1013 }
];

export function FindLiveTag(id: string): LiveTagOption | null {
    const target = String(id || "");
    for (let i = 0; i < LIVE_TAG_OPTIONS.length; i++) {
        if (LIVE_TAG_OPTIONS[i].id === target) {
            return LIVE_TAG_OPTIONS[i];
        }
    }
    return null;
}

export function GetSelectedLiveTags(ids: any): LiveTagOption[] {
    const selected = {}
    if (Array.isArray(ids)) {
        ids.forEach((id) => {
            selected[String(id)] = true
        })
    }
    const result: LiveTagOption[] = []
    LIVE_TAG_OPTIONS.forEach((tag) => {
        if (selected[tag.id]) result.push(tag)
    })
    // 至少保留“推荐”，避免标签栏被清空
    if (!result.length) result.push(LIVE_TAG_OPTIONS[0])
    return result
}

// 兼容旧版只保存 id 的本地数据，以及新版保存完整标签对象的数据
export function ParseStoredLiveTags(value: any): LiveTagOption[] {
    if (!Array.isArray(value)) return []
    const result: LiveTagOption[] = []
    value.forEach((item: any) => {
        if (typeof item === "string") {
            const found = FindLiveTag(item)
            if (found) result.push(found)
            return
        }
        if (item && item.id && item.name) {
            result.push({
                id: String(item.id),
                name: String(item.name),
                parentAreaId: Number(item.parentAreaId) || 0,
                areaId: Number(item.areaId) || 0
            })
        }
    })
    return result
}
