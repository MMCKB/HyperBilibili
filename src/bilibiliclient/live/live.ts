// 首页直播列表接口。
// B 站网页直播接口对 Referer/Origin 比较敏感，且部分 CDN 节点会返回 -352，
// 因此这里按“多个入口 + 多种解析方式”依次降级，避免单个接口失败导致整个直播页不可用。

import { crypto } from "../../tsimports";

const LIVE_LIST_SOURCES = [
    {
        // 全站 / 分区按人气排序，支持分页，最稳定
        url: (page: number, pageSize: number, parentAreaId: number, areaId: number) =>
            `https://api.live.bilibili.com/room/v1/Area/getRoomList?platform=web&parent_area_id=${parentAreaId}&area_id=${areaId}&sort_type=online&page=${page}&page_size=${pageSize}`,
        pick: (body: any) => {
            const data = body && body.data
            return Array.isArray(data) ? data : ((data && data.list) || [])
        }
    },
    {
        // 网页首页推荐直播
        url: (page: number, pageSize: number) =>
            `https://api.live.bilibili.com/xlive/web-interface/v1/webMain/getMoreRecList?platform=web&page=${page}&page_size=${pageSize}`,
        pick: (body: any) => {
            const data = body && body.data
            return (data && data.recommend_room_list) || []
        }
    },
    {
        // 直播首页模块（room_list 是模块数组，需要展开）
        url: () => "https://api.live.bilibili.com/xlive/web-interface/v1/index/getList?platform=web",
        pick: (body: any) => {
            const data = body && body.data
            const modules = (data && data.room_list) || []
            const list: any[] = []
            modules.forEach((module: any) => {
                if (module && Array.isArray(module.list)) {
                    list.push(...module.list)
                }
            })
            return list
        }
    }
]

function parseBody(data: any): any {
    if (typeof data === "string") {
        const text = data.trim()
        if (!text) return null
        try {
            return JSON.parse(text)
        } catch (e) {
            return null
        }
    }
    return data && typeof data === "object" ? data : null
}

// 项目里的 getRequest 在不同 Vela 版本/接口上可能返回两种形状：
// 1. { code: 200, data: { code: 0, data: ... } }（通用封装）
// 2. { code: 0, data: ... }（已经解包的 B 站响应）
// 这里统一取出真正带 B 站 code 的响应体。
function extractApiBody(response: any): any {
    let body = parseBody(response)
    for (let i = 0; i < 3; i++) {
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            break
        }
        if (Number(body.code) === 200 && body.data !== undefined) {
            const next = parseBody(body.data)
            if (Array.isArray(next)) {
                return { code: 0, data: next }
            }
            if (next && typeof next === "object" && next.code !== undefined) {
                body = next
                continue
            }
            if (next && typeof next === "object") {
                return { code: 0, data: next }
            }
        }
        break
    }
    return body
}

function normalizeLiveImage(url: any): string {
    if (typeof url !== "string" || !url) {
        return ""
    }
    if (url.indexOf("//") === 0) return "https:" + url
    if (url.indexOf("http://") === 0) return "https://" + url.slice(7)
    return url
}

function normalizeLiveRoom(item: any): any {
    const cover = item.system_cover || item.cover || item.user_cover || item.keyframe || item.room_cover || ""
    const roomId = item.roomid || item.room_id || item.id
    return {
        roomid: roomId ? String(roomId) : "",
        uid: String(item.uid || item.up_id || ""),
        title: String(item.title || "直播"),
        uname: String(item.uname || ""),
        face: normalizeLiveImage(item.face),
        cover: normalizeLiveImage(cover),
        area: String(item.area_v2_name || item.area_name || item.areaName || ""),
        online: Number(item.online) || 0,
        watchedText: String(item.text_small || "")
    }
}

async function fetchLiveBody(client: any, url: string): Promise<any> {
    // 1. 先用项目通用请求方法（内部会处理 Cookie、失败日志和响应封装）
    try {
        const response = await client.getRequest(url)
        const body = extractApiBody(response)
        if (body) return body
    } catch (e) {
        global.logger.error("[getLiveRooms] common request failed:", url, e)
    }

    // 2. 通用方法失败时，用直播专用 Referer 直接请求
    const baseHeaders = typeof client.getHeaders === "function" ? client.getHeaders() : {}
    const header = {
        ...baseHeaders,
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://live.bilibili.com/",
        "Origin": "https://live.bilibili.com"
    }
    try {
        const response = await client.fetch.fetch({
            url,
            responseType: "json",
            header
        })
        const body = extractApiBody(response && response.data !== undefined ? response.data : response)
        if (body) return body
    } catch (e) {
        global.logger.error("[getLiveRooms] direct request failed:", url, e)
    }

    // 3. 最后用 text 方式手动解析，兼容返回字符串的设备
    try {
        const response = await client.fetch.fetch({
            url,
            responseType: "text",
            header
        })
        const body = extractApiBody(response && response.data !== undefined ? response.data : response)
        if (body) return body
    } catch (e) {
        global.logger.error("[getLiveRooms] text request failed:", url, e)
    }

    return null
}

const LIVE_APP_KEY = "dfca71928277209b";
const LIVE_APP_SEC = "b5475a8825547a4fc26c7d518eaaa02e";
const LIVE_APP_STATISTICS = '{"appId":1,"platform":3,"version":"8.43.0","abtest":""}';

function encodeLiveParams(params: Record<string, any>): string {
    return Object.keys(params)
        .sort()
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
        .join("&");
}

// PiliPlus AppSign 同款签名：按参数名排序拼接后加 appsec 做 MD5
function createLiveAppParams(client: any, extra: Record<string, any> = {}): Record<string, any> {
    const params: Record<string, any> = {
        actionKey: "appkey",
        build: 8430300,
        channel: "master",
        version: "8.43.0",
        c_locale: "zh_CN",
        device: "android",
        disable_rcmd: 0,
        mobi_app: "android",
        platform: "android",
        s_locale: "zh_CN",
        statistics: LIVE_APP_STATISTICS,
        ...extra
    };
    if (client && client.accessKey) {
        params.access_key = client.accessKey;
    }
    params.appkey = LIVE_APP_KEY;
    params.ts = String(Math.floor(Date.now() / 1000));
    const query = encodeLiveParams(params);
    params.sign = String(crypto.hashDigest({ data: query + LIVE_APP_SEC, algo: "MD5" })).toLowerCase();
    return params;
}

// 直播接口大多使用通用 getRequest 的返回封装，这里统一定位真实响应体。
async function requestLiveApi(client: any, url: string): Promise<any> {
    const body = await fetchLiveBody(client, url)
    if (!body) {
        throw new Error("empty response")
    }
    if (Number(body.code) !== 0) {
        throw new Error(body.message || body.msg || `code ${body.code}`)
    }
    return body.data || {}
}

// 直播写接口（POST），优先使用直播站 Referer，保证 Cookie 和 Origin 与网页端一致
async function postLiveBody(client: any, url: string, body: string): Promise<any> {
    const baseHeaders = typeof client.getHeaders === "function" ? client.getHeaders() : {}
    const header = {
        ...baseHeaders,
        "Content-Type": "application/x-www-form-urlencoded",
        "Referer": "https://live.bilibili.com/",
        "Origin": "https://live.bilibili.com"
    }
    try {
        const response = await client.fetch.fetch({
            url,
            method: "POST",
            data: body,
            header,
            responseType: "json"
        })
        const parsed = extractApiBody(response && response.data !== undefined ? response.data : response)
        if (parsed) return parsed
    } catch (e) {
        global.logger.error("[postLiveBody] direct request failed:", url, e)
    }

    try {
        const response = await client.postRequest(url, body, "application/x-www-form-urlencoded")
        const parsed = extractApiBody(response)
        if (parsed) return parsed
    } catch (e) {
        global.logger.error("[postLiveBody] fallback request failed:", url, e)
    }

    return null
}

const LIVE_RANK_SWITCH: { [key: string]: string } = {
    online_rank: "contribution_rank",
    daily_rank: "today_rank",
    weekly_rank: "current_week_rank",
    monthly_rank: "current_month_rank"
}

export const BilibiliClientLiveMethods = {
    // 获取直播列表（全站或分区，按人气排序）
    async getLiveRooms(this: any, page: number = 1, pageSize: number = 10, parentAreaId: number = 0, areaId: number = 0): Promise<any[]> {
        const errors: string[] = []

        for (let i = 0; i < LIVE_LIST_SOURCES.length; i++) {
            // 分区筛选只走支持分区参数的接口，避免降级到全站列表
            if (parentAreaId && i > 0) {
                break
            }
            const source = LIVE_LIST_SOURCES[i]
            const url = source.url(page, pageSize, parentAreaId, areaId)
            try {
                const body = await fetchLiveBody(this, url)
                if (!body) {
                    throw new Error("empty response")
                }
                if (Number(body.code) !== 0) {
                    throw new Error(`code ${body.code}${body.message || body.msg ? ": " + (body.message || body.msg) : ""}`)
                }
                const list = source.pick(body)
                const rooms = (Array.isArray(list) ? list : [])
                    .map(normalizeLiveRoom)
                    .filter((item: any) => !!item.roomid)
                if (!rooms.length) {
                    if (parentAreaId) {
                        return []
                    }
                    throw new Error("empty live list")
                }
                global.logger.log("[getLiveRooms] loaded", rooms.length, "rooms from source", i)
                return rooms.slice(0, pageSize)
            } catch (e) {
                const message = e && e.message ? e.message : String(e)
                errors.push(message)
                global.logger.error("[getLiveRooms] source", i, "failed:", message)
            }
        }

        throw new Error(errors[0] || "empty live list")
    },

    // 获取直播详情（H5 接口带 watched_show 和 live_start_time）
    async getLiveRoomDetail(this: any, roomId: string): Promise<any> {
        const url = `https://api.live.bilibili.com/xlive/web-room/v1/index/getH5InfoByRoom?room_id=${encodeURIComponent(roomId)}`
        return requestLiveApi(this, url)
    },

    // 获取我的关注中正在直播的直播间
    async getLiveFollowRooms(this: any, page: number = 1, pageSize: number = 9): Promise<any> {
        const url = `https://api.live.bilibili.com/xlive/web-ucenter/user/following?page=${page}&page_size=${pageSize}&ignoreRecord=1&hit_ab=true`
        const data = (await requestLiveApi(this, url)) || {}
        const list = (data.list || [])
            .filter((item: any) => Number(item.live_status) === 1)
            .map(normalizeLiveRoom)
            .filter((item: any) => !!item.roomid)
        return {
            list,
            liveCount: Number(data.live_count) || list.length,
            count: Number(data.count) || list.length
        }
    },

    // 获取直播全部分区/标签（PiliPlus liveAreaList 接口）
    async getLiveAreaGroups(this: any): Promise<any[]> {
        const data = await requestLiveApi(
            this,
            "https://api.live.bilibili.com/xlive/app-interface/v2/index/getAreaList"
        )
        return (data && data.list ? data.list : []).map((group: any) => ({
            id: group.id !== undefined && group.id !== null ? String(group.id) : "",
            name: String(group.name || ""),
            list: (group.area_list || []).map((item: any) => ({
                id: item.id !== undefined && item.id !== null ? String(item.id) : "",
                name: String(item.name || ""),
                parentAreaId: String(item.parent_id !== undefined && item.parent_id !== null ? item.parent_id : (group.id !== undefined ? group.id : "")),
                areaId: item.id !== undefined && item.id !== null ? String(item.id) : "",
                parentName: String(item.parent_name || group.name || "")
            }))
        }))
    },

    // 获取我的直播常用标签（PiliPlus get_fav_tag）；未登录/无数据时返回 null
    async getLiveFavTag(this: any): Promise<any[] | null> {
        const params = createLiveAppParams(this)
        const url = `https://api.live.bilibili.com/xlive/app-interface/v2/second/get_fav_tag?${encodeLiveParams(params)}`
        const data = await requestLiveApi(this, url)
        if (!data || !Array.isArray(data.tags)) {
            return null
        }
        return data.tags
            .map((item: any) => ({
                id: `${Number(item.parent_id) || 0}_${Number(item.id) || 0}`,
                name: String(item.name || ""),
                parentAreaId: Number(item.parent_id) || 0,
                areaId: Number(item.id) || 0,
                parentName: String(item.parent_name || "")
            }))
            .filter((tag: any) => !!tag.name && !!tag.areaId)
    },

    // 保存我的直播常用标签（PiliPlus set_fav_tag），tags 传标签对象或分区 id 数组
    async setLiveFavTag(this: any, tags: any[]): Promise<boolean> {
        const areaIds = (Array.isArray(tags) ? tags : [])
            .map((tag: any) => Number(tag && typeof tag === "object" ? tag.areaId : tag) || 0)
            .filter((id: number) => id > 0)
        const extra: Record<string, any> = { tags: areaIds.join(",") }
        if (this.biliJct) {
            extra.csrf = this.biliJct
        }
        const params = createLiveAppParams(this, extra)
        const body = encodeLiveParams(params)
        const response = await postLiveBody(
            this,
            "https://api.live.bilibili.com/xlive/app-interface/v2/second/set_fav_tag",
            body
        )
        if (!response) {
            throw new Error("empty response")
        }
        if (Number(response.code) !== 0) {
            throw new Error(response.message || response.msg || `code ${response.code}`)
        }
        return true
    },

    // 获取直播间观众贡献榜（在线/日/周/月）
    async getLiveAudienceRank(this: any, ruid: string, roomId: string, rankType: string, page: number = 1, pageSize: number = 100): Promise<any> {
        const switchName = LIVE_RANK_SWITCH[rankType] || LIVE_RANK_SWITCH.online_rank
        const url = `https://api.live.bilibili.com/xlive/general-interface/v1/rank/queryContributionRank?ruid=${encodeURIComponent(ruid)}&room_id=${encodeURIComponent(roomId)}&page=${page}&page_size=${pageSize}&type=${encodeURIComponent(rankType)}&switch=${encodeURIComponent(switchName)}&platform=web`
        const data = (await requestLiveApi(this, url)) || {}
        return {
            count: Number(data.count) || 0,
            list: (data.item || []).map((item: any, index: number) => ({
                uid: String(item.uid || ""),
                name: String(item.name || ""),
                face: normalizeLiveImage(item.face),
                score: Number(item.score) || 0,
                rank: Number(item.rank) || index + 1
            }))
        }
    }
};
