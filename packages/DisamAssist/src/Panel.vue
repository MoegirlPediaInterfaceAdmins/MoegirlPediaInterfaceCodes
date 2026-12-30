<template>
    <div v-for="(error, index) in errors" :key="index" class="disamassist-error">
        <cdx-message type="error">{{ error }}</cdx-message>
        <cdx-button weight="quiet" @click="errors.splice(index, 1)">{{ uls("关闭", "關閉") }}</cdx-button>
    </div>
    <template v-if="session">
        <cdx-card class="disamassist-box" role="region" :aria-label="uls('消歧义', '消歧義')">
            <template #title>
                <span class="disamassist-top">
                    <span aria-live="polite">
                        <a v-if="session.current" :href="url">{{ session.current.page.title }}</a>
                        <template v-else-if="session.loading">{{ uls("正在查找入链…", "正在查找反向連結…") }}</template>
                        <template v-else-if="session.failed">{{ uls("加载失败", "載入失敗") }}<template v-if="session.failedPage">：{{ session.failedPage }}</template></template>
                        <template v-else>{{ uls("没有需要消歧义的链接了。", "沒有需要消歧義的連結了。") }}</template>
                    </span>
                    <span class="disamassist-counter">提交中：{{ count }} · {{ uls("临时储存", "臨時儲存") }}：{{ session.stored }}</span>
                </span>
            </template>
            <template #description>
                <span class="disamassist-content">
                    <cdx-progress-bar v-if="session.loading" :aria-label="uls('加载中', '載入中')" />
                    <span
                        v-if="session.current"
                        class="disamassist-context"
                        :class="{ 'disamassist-preserve-linebreaks': cfg.preserveLineBreaks }"
                        :style="{ '--disamassist-context-lines': cfg.numContextLines }"
                    >{{ context[0] }}<strong class="disamassist-inclink">{{ context[1] }}</strong>{{ context[2] }}</span>
                    <span class="disamassist-actions">
                        <span v-if="session.current" class="disamassist-group">
                            <cdx-button action="progressive" @click="input = ''; dialog = true">{{ uls("链接到其它页面", "連結到其它頁面") }}</cdx-button>
                            <cdx-button action="destructive" :disabled="session.current.page.redirect" @click="session.choose(null)">{{ uls("移除内链", "移除內鏈") }}</cdx-button>
                            <cdx-button @click="session.choose()">{{ uls("跳过", "跳過") }}</cdx-button>
                        </span>
                        <span v-if="session.failed" class="disamassist-group">
                            <cdx-button @click="session.nextPage()">{{ uls("重试", "重試") }}</cdx-button>
                            <cdx-button v-if="session.failedPage" @click="session.skipFailedPage()">{{ uls("跳过当前页面", "跳過當前頁面") }}</cdx-button>
                        </span>
                        <span class="disamassist-group disamassist-save">
                            <cdx-button :disabled="session.loading || !session.history.length" @click="session.undo()">{{ uls("复原", "復原") }}</cdx-button>
                            <cdx-button @click="finish(true)">{{ uls("保存并重新整理", "儲存並重新整理") }}</cdx-button>
                            <cdx-button action="progressive" weight="primary" @click="finish(false)">{{ uls("保存并关闭", "儲存並關閉") }}</cdx-button>
                        </span>
                    </span>
                </span>
            </template>
        </cdx-card>
        <cdx-dialog
            v-model:open="dialog"
            :title="uls('链接到其它页面', '連結到其它頁面')"
            :primary-action="primaryAction"
            :default-action="{ label: '取消' }"
            @primary="submit()"
            @default="dialog = false"
        >
            <cdx-field>
                <template #label>{{ uls("新的链接目标", "新的連結目標") }}</template>
                <cdx-text-input v-model="input" @keydown.enter="submit" />
            </cdx-field>
        </cdx-dialog>
        <teleport v-for="(marker, index) in markers" :key="index" :to="marker.host">
            <cdx-button weight="quiet" action="progressive" :disabled="!session.current" @click="session.choose(marker.title)">{{ marker.label }}</cdx-button>
        </teleport>
    </template>
    <cdx-card v-else-if="count" class="disamassist-box" role="status">
        <template #title>{{ uls("编辑提交中", "編輯提交中") }}（{{ count }}）<template v-if="limited"> · {{ uls("预计剩余", "預計剩餘") }} {{ estimate }}</template></template>
        <template #description>
            <span class="disamassist-content">
                <cdx-progress-bar :aria-label="uls('编辑提交中', '編輯提交中')" />
                <cdx-message type="notice">{{ uls("在所有编辑提交前，请勿关闭此页面或在多个页面同时使用 DisamAssist。", "在所有編輯提交前，請勿關閉此頁面或在多個頁面同時使用 DisamAssist。") }}</cdx-message>
            </span>
        </template>
    </cdx-card>
</template>

<script lang="ts">
import { component } from "./app.ts";

export default component;
</script>
