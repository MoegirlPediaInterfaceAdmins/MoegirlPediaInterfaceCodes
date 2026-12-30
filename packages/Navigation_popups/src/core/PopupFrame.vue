<template>
    <div class="popup-header">
        <div ref="heading" class="popup-heading"></div>
        <div class="popup-controls">
            <CdxButton
                type="button"
                weight="quiet"
                size="small"
                :title="pinned ? '取消固定' : '固定'"
                :aria-label="pinned ? '取消固定' : '固定'"
                :aria-pressed="pinned"
                @click="$emit('togglePin')"
            >
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="currentColor">
                    <path d="M5 2h10v2h-1v5l2 2v2h-5v4l-1 2-1-2v-4H4v-2l2-2V4H5z" />
                </svg>
            </CdxButton>
            <CdxButton
                type="button"
                weight="quiet"
                size="small"
                :title="closeLabel"
                :aria-label="closeLabel"
                @click="$emit('close')"
            >
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="currentColor">
                    <path d="M4 2.6 10 8.6 16 2.6 17.4 4 11.4 10 17.4 16 16 17.4 10 11.4 4 17.4 2.6 16 8.6 10 2.6 4z" />
                </svg>
            </CdxButton>
        </div>
    </div>
    <!-- 槽内容由原有填充器管理，切换固定状态时保留异步写入的节点。 -->
    <div ref="body" class="popup-scroll-body"></div>
</template>

<script lang="ts">
import { CdxButton, Vue } from "./runtime.ts";

export default Vue.defineComponent({
    name: "PopupFrame",
    components: { CdxButton },
    emits: ["togglePin", "close"],
    data: () => ({
        pinned: false,
        closeLabel: wgULS("关闭", "關閉"),
    }),
});
</script>
