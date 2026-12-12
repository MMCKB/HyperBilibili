export const BilibiliClientFavFolderMethods = {
    // 新建收藏夹。返回 B 站接口的完整响应，由页面判断 code 和错误提示。
    async createFavouriteFolder(this: any, title: string, intro: string = "", isPublic: boolean = true): Promise<any> {
        const url = "https://api.bilibili.com/x/v3/fav/folder/add";
        const body = `title=${encodeURIComponent(title)}&intro=${encodeURIComponent(intro)}&privacy=${isPublic ? 0 : 1}&cover=&csrf=${encodeURIComponent(this.biliJct)}`;
        const response = await this.postRequest(url, body, "application/x-www-form-urlencoded");
        return response && response.data;
    },

    // 获取用户创建的所有收藏夹信息
    async getUserFavouriteFolders(this: any, mid: string, type: number = 0, rid: string = null): Promise<any> {
        let url = `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&type=${type}`;
        if (rid) url += `&rid=${rid}`;
        const response = await this.getRequest(url);
        return response.data.data;
    },

    // 获取用户所有收藏夹及目标视频在各收藏夹中的收藏状态
    // 返回的每个 folder 对象中包含 fav_state 字段：0=未收藏, 1=已收藏
    async getUserFavouriteFoldersWithVideoState(this: any, mid: string, aid: string): Promise<any> {
        const url = `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&type=2&rid=${aid}`;
        const response = await this.getRequest(url);
        return response.data.data;
    },

    // 获取用户所有收藏夹及任意资源在各收藏夹中的收藏状态
    // type：2=视频稿件，24=番剧剧集；rid 对应稿件 aid 或番剧 ep_id
    async getUserFavouriteFoldersWithResourceState(this: any, mid: string, rid: string, type: number = 2): Promise<any> {
        const url = `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&type=${type}&rid=${encodeURIComponent(rid)}`;
        const response = await this.getRequest(url);
        return response.data.data;
    },

    // 收藏/取消收藏任意资源（type：2=视频稿件，24=番剧剧集）
    async dealFavouriteResource(this: any, rid: string, type: number, addIds: string[], delIds: string[]): Promise<any> {
        const url = "https://api.bilibili.com/x/v3/fav/resource/deal";
        const data = `rid=${encodeURIComponent(rid)}&csrf=${encodeURIComponent(this.biliJct || "")}&type=${type}` +
            `&add_media_ids=${encodeURIComponent(addIds.join(","))}&del_media_ids=${encodeURIComponent(delIds.join(","))}`;
        const response = await this.postRequest(url, data, "application/x-www-form-urlencoded");
        const body = response && response.data && response.data.code !== undefined ? response.data : response;
        return body && body.code;
    },

    // 获取目标收藏夹元数据
    async getFavouriteFolderMetadata(this: any, mlid: string): Promise<any> {
        const url = `https://api.bilibili.com/x/v3/fav/folder/info?media_id=${mlid}`;
        const response = await this.getRequest(url);
        return response.data.data;
    },

    // 获取目标收藏夹内容
    async getFavouriteFolderContent(this: any, mlid: string, pn: number, ps: number = 10, keyword: string = null): Promise<any> {
        let url = `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${mlid}&ps=${ps}&pn=${pn}`;
        if (keyword) url += `&keyword=${keyword}`;
        const response = await this.getRequest(url);
        return response.data.data;
    }
}