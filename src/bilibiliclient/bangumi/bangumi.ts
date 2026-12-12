// 番剧（PGC）相关接口：首页推荐、番剧索引、我的追番、番剧详情、追番与互动状态。

function normalizeImage(url: any): string {
    if (typeof url !== "string" || !url) {
        return "";
    }
    if (url.indexOf("//") === 0) return "https:" + url;
    if (url.indexOf("http://") === 0) return "https://" + url.slice(7);
    return url;
}

// 项目里的 getRequest 在不同 Vela 版本上可能返回两种形状：
// 1. { code: 200, data: { code: 0, data: ... } }（通用封装）
// 2. { code: 0, data: ... }（已经解包的 B 站响应）
// 这里统一取出真正带 B 站 code 的响应体。
function extractApiBody(response: any): any {
    let body = response;
    for (let i = 0; i < 3; i++) {
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            break;
        }
        if (Number(body.code) === 200 && body.data !== undefined) {
            body = body.data;
            continue;
        }
        break;
    }
    return body;
}

function getApiBody(response: any): any {
    const body = extractApiBody(response);
    if (!body) {
        throw new Error("empty response");
    }
    if (Number(body.code) !== 0) {
        throw new Error(body.message || body.msg || `code ${body.code}`);
    }
    return body;
}

// POST 请求在不同 Vela 版本上同样可能返回带 code:200 的外层封装
function getPostResultBody(response: any): any {
    if (!response || typeof response !== "object") return response;
    if (response.data && typeof response.data === "object" && response.data.code !== undefined) {
        return response.data;
    }
    return response;
}

function encodeQuery(params: Record<string, any>): string {
    return Object.keys(params)
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
        .join("&");
}

function normalizeBangumiItem(item: any): any {
    return {
        seasonId: item.season_id !== undefined && item.season_id !== null ? String(item.season_id) : "",
        title: String(item.title || "番剧"),
        cover: normalizeImage(item.cover),
        indexShow: String(item.index_show || ""),
        badge: String(item.badge || ""),
        score: Number(item.score) > 0 ? String(item.score) : "",
        order: String(item.order || ""),
        link: String(item.link || "")
    };
}

function normalizeBangumiFollowItem(item: any): any {
    const base = normalizeBangumiItem(item);
    const newEp = item.new_ep || {};
    return Object.assign(base, {
        indexShow: String(newEp.index_show || item.renewal_time || base.indexShow || ""),
        progress: String(item.progress || "")
    });
}

function normalizeSeasonItem(item: any): any {
    const newEp = item.new_ep || {};
    const stat = item.stat || {};
    return {
        seasonId: item.season_id !== undefined && item.season_id !== null ? String(item.season_id) : "",
        title: String(item.season_title || item.title || "番剧"),
        cover: normalizeImage(item.cover),
        horizontalCover: normalizeImage(item.horizontal_cover_169 || item.horizontal_cover_1610 || ""),
        badge: String(item.badge || ""),
        indexShow: String(newEp.index_show || ""),
        favorites: Number(stat.favorites) || 0,
        views: Number(stat.views) || 0
    };
}

function normalizeEpisode(item: any): any {
    return {
        epId: item.ep_id !== undefined && item.ep_id !== null ? String(item.ep_id) : (item.id !== undefined ? String(item.id) : ""),
        aid: item.aid !== undefined && item.aid !== null ? String(item.aid) : "",
        bvid: String(item.bvid || ""),
        cid: item.cid !== undefined && item.cid !== null ? String(item.cid) : "",
        title: String(item.show_title || item.long_title || item.title || ""),
        shortTitle: String(item.title || ""),
        badge: String(item.badge || (item.badge_info && item.badge_info.text) || ""),
        cover: normalizeImage(item.cover || item.ep_cover || ""),
        duration: Number(item.duration) || 0,
        pubTime: Number(item.pub_time) || 0,
        subtitle: String(item.subtitle || "")
    };
}

export const BilibiliClientBangumiMethods = {
    // PGC 索引筛选条件（番剧 season_type=1；影视 index_type=102）
    async getBangumiIndexCondition(this: any, indexType: number = 0): Promise<any> {
        const url = indexType
            ? `https://api.bilibili.com/pgc/season/index/condition?type=0&index_type=${indexType}`
            : "https://api.bilibili.com/pgc/season/index/condition?season_type=1&type=0";
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const data = body.data || {};
        return {
            orders: (Array.isArray(data.order) ? data.order : []).map((item: any) => ({
                field: String(item.field || ""),
                name: String(item.name || ""),
                sort: String(item.sort || "0")
            })),
            filters: (Array.isArray(data.filter) ? data.filter : []).map((group: any) => ({
                field: String(group.field || ""),
                name: String(group.name || ""),
                values: (Array.isArray(group.values) ? group.values : []).map((value: any) => ({
                    keyword: String(value.keyword !== undefined && value.keyword !== null ? value.keyword : ""),
                    name: String(value.name || "")
                }))
            }))
        };
    },

    // 番剧/影视索引列表。params 为筛选条件，index_type=102 时走影视索引
    async getBangumiIndex(this: any, page: number = 1, pageSize: number = 20, params: any = null): Promise<any> {
        const query = Object.assign({
            st: 1,
            order: 3,
            season_version: -1,
            spoken_language_type: -1,
            area: -1,
            is_finish: -1,
            copyright: -1,
            season_status: -1,
            season_month: -1,
            year: -1,
            style_id: -1,
            sort: 0,
            season_type: 1,
            pagesize: pageSize,
            type: 1,
            page
        }, params || {});
        const mediaType = query.index_type !== undefined && query.index_type !== null && Number(query.index_type) !== 0
            ? "cinema"
            : "bangumi";
        if (mediaType === "cinema") {
            // 影视索引不使用 season_type
            delete query.season_type;
        }
        const url = "https://api.bilibili.com/pgc/season/index/result?" + encodeQuery(query);
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const data = body.data || {};
        return {
            list: (Array.isArray(data.list) ? data.list : [])
                .map((item: any) => Object.assign(normalizeBangumiItem(item), { mediaType }))
                .filter((item: any) => !!item.seasonId),
            hasMore: !!data.has_next
        };
    },

    // 我的追番/追剧（type：1=番剧，2=影视；需要登录）
    async getBangumiFollowList(this: any, page: number = 1, pageSize: number = 10, type: number = 1): Promise<any> {
        const mid = this.accountInfo && this.accountInfo.mid;
        if (!mid) {
            return { list: [], total: 0 };
        }
        const mediaType = type === 2 ? "cinema" : "bangumi";
        const url = `https://api.bilibili.com/x/space/bangumi/follow/list?type=${type}&follow_status=0&pn=${page}&ps=${pageSize}&vmid=${mid}`;
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const data = body.data || {};
        return {
            list: (Array.isArray(data.list) ? data.list : [])
                .map((item: any) => Object.assign(normalizeBangumiFollowItem(item), { mediaType }))
                .filter((item: any) => !!item.seasonId),
            total: Number(data.total) || 0
        };
    },

    // 番剧详情（含正片剧集、系列合集与追番状态）
    async getBangumiDetail(this: any, seasonId: string | number): Promise<any> {
        const url = `https://api.bilibili.com/pgc/view/web/season?season_id=${encodeURIComponent(String(seasonId))}`;
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const result = body.result || body.data || {};
        const rating = result.rating || {};
        const stat = result.stat || {};
        const publish = result.publish || {};
        const newEp = result.new_ep || {};
        const userStatus = result.user_status || {};
        const episodes = (Array.isArray(result.episodes) ? result.episodes : [])
            .map(normalizeEpisode)
            .filter((item: any) => !!item.epId);
        const sections = (Array.isArray(result.section) ? result.section : [])
            .map((section: any) => ({
                title: String(section.title || "其他"),
                episodes: (Array.isArray(section.episodes) ? section.episodes : [])
                    .map(normalizeEpisode)
                    .filter((item: any) => !!item.epId)
            }))
            .filter((section: any) => section.episodes.length > 0);
        return {
            seasonId: result.season_id !== undefined && result.season_id !== null ? String(result.season_id) : String(seasonId),
            title: String(result.title || "番剧"),
            cover: normalizeImage(result.cover),
            evaluate: String(result.evaluate || ""),
            score: Number(rating.score) > 0 ? String(rating.score) : "",
            scoreCount: Number(rating.count) || 0,
            followText: String(stat.follow_text || ""),
            favorites: Number(stat.favorites) || 0,
            views: Number(stat.views) || Number(stat.view) || 0,
            like: Number(stat.likes) || Number(stat.like) || 0,
            coin: Number(stat.coins) || Number(stat.coin) || 0,
            favorite: Number(stat.favorite) || 0,
            reply: Number(stat.reply) || 0,
            indexShow: String(newEp.index_show || ""),
            newEpDesc: String(newEp.desc || ""),
            newEpTitle: String(newEp.title || ""),
            pubTimeShow: String(publish.pub_time_show || ""),
            isFinish: Number(publish.is_finish) === 1,
            followed: Number(userStatus.follow) === 1,
            favored: Number(userStatus.favored) === 1,
            followStatus: Number(userStatus.follow_status) || 0,
            episodes,
            sections,
            seasons: (Array.isArray(result.seasons) ? result.seasons : [])
                .map(normalizeSeasonItem)
                .filter((item: any) => !!item.seasonId),
            total: Number(result.total) || episodes.length
        };
    },

    // 番剧剧集互动状态（点赞/投币/收藏）
    async getBangumiCommunity(this: any, epId: string | number): Promise<any> {
        let url = `https://api.bilibili.com/pgc/season/episode/community?ep_id=${encodeURIComponent(String(epId))}`;
        const mid = this.accountInfo && this.accountInfo.mid;
        if (mid) {
            url += `&mid=${encodeURIComponent(String(mid))}`;
        }
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const data = body.data || {};
        return {
            like: Number(data.like) === 1,
            coinNumber: Number(data.coin_number) || 0,
            favorite: Number(data.favorite) === 1
        };
    },

    // 番剧剧集点赞状态（PGC 使用 aid）
    async isBangumiLikedByAID(this: any, aid: string | number): Promise<any> {
        const url = `https://api.bilibili.com/x/web-interface/archive/has/like?aid=${encodeURIComponent(String(aid))}`;
        const response = await this.getRequest(url);
        return response && response.data ? response.data.data : false;
    },

    // 番剧剧集投币状态（PGC 使用 aid）
    async isBangumiCoinedByAID(this: any, aid: string | number): Promise<any> {
        const url = `https://api.bilibili.com/x/web-interface/archive/coins?aid=${encodeURIComponent(String(aid))}`;
        const response = await this.getRequest(url);
        if (!response || !response.data || !response.data.data) return 0;
        return Number(response.data.data.multiply) || 0;
    },

    // 番剧剧集点赞（PGC 使用 aid 调用通用点赞接口）
    async likeBangumiEpisode(this: any, aid: string | number, like: number): Promise<any> {
        const body = `aid=${encodeURIComponent(String(aid))}&like=${like}&csrf=${encodeURIComponent(this.biliJct || "")}`;
        const response = await this.postRequest(
            "https://api.bilibili.com/x/web-interface/archive/like",
            body,
            "application/x-www-form-urlencoded"
        );
        return getPostResultBody(response);
    },

    // 番剧剧集投币（PGC 使用 aid）
    async coinBangumiEpisode(this: any, aid: string | number, multiply: number, selectLike: number = 0): Promise<any> {
        const body = `aid=${encodeURIComponent(String(aid))}&multiply=${multiply}` +
            `&select_like=${selectLike ? 1 : 0}&csrf=${encodeURIComponent(this.biliJct || "")}`;
        const response = await this.postRequest(
            "https://api.bilibili.com/x/web-interface/coin/add",
            body,
            "application/x-www-form-urlencoded"
        );
        return getPostResultBody(response);
    },

    // 番剧剧集加入稍后再看（PGC 使用 aid）
    async addBangumiWatchLater(this: any, aid: string | number): Promise<any> {
        const body = `aid=${encodeURIComponent(String(aid))}&csrf=${encodeURIComponent(this.biliJct || "")}`;
        const response = await this.postRequest(
            "https://api.bilibili.com/x/v2/history/toview/add",
            body,
            "application/x-www-form-urlencoded"
        );
        return getPostResultBody(response);
    },

    // 追番状态（详情页 user_status 偶尔不返回，这里单独查询）
    async getBangumiSeasonStatus(this: any, seasonId: string | number): Promise<any> {
        const url = `https://api.bilibili.com/pgc/view/web/season/user/status?season_id=${encodeURIComponent(String(seasonId))}`;
        const response = await this.getRequest(url);
        const body = getApiBody(response);
        const result = body.result || body.data || {};
        const followStatus = Number(result.follow_status) || 0;
        return {
            followed: Number(result.follow) === 1 || followStatus > 0,
            followStatus
        };
    },

    // 追番 / 取消追番
    async followBangumi(this: any, seasonId: string | number): Promise<any> {
        const body = `season_id=${encodeURIComponent(String(seasonId))}&csrf=${encodeURIComponent(this.biliJct || "")}`;
        const response = await this.postRequest(
            "https://api.bilibili.com/pgc/web/follow/add",
            body,
            "application/x-www-form-urlencoded"
        );
        return getPostResultBody(response);
    },

    async unfollowBangumi(this: any, seasonId: string | number): Promise<any> {
        const body = `season_id=${encodeURIComponent(String(seasonId))}&csrf=${encodeURIComponent(this.biliJct || "")}`;
        const response = await this.postRequest(
            "https://api.bilibili.com/pgc/web/follow/del",
            body,
            "application/x-www-form-urlencoded"
        );
        return getPostResultBody(response);
    }
};
