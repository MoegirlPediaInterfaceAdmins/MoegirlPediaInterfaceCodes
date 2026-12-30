<template>
    <div class="popup-diff">
        <div v-if="dates.length" class="popup_diff_dates">
            <a v-for="date in dates" :key="date.url" :href="date.url">
                <b>{{ date.label }}</b> <time>{{ date.text }}</time>
            </a>
        </div>
        <div v-for="(chunk, index) in chunks" :key="index" class="popup-diff-chunk" v-html="chunk"></div>
        <CdxMessage v-if="warning" type="warning" inline>{{ warning }}</CdxMessage>
    </div>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { CdxMessage, Vue } from "./runtime.ts";

export default Vue.defineComponent({
    components: { CdxMessage },
    props: {
        dates: { type: Array as PropType<{ label: string; url: string; text: string }[]>, required: true },
        chunks: { type: Array as PropType<string[]>, required: true },
        warning: { type: String, required: true },
    },
});
</script>
