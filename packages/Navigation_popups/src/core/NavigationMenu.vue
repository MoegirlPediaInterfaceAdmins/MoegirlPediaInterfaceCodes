<template>
    <template v-for="(part, index) in parts" :key="index">
        <div v-if="part.rows" class="popup_drop">
            <CdxButton v-if="part.label" class="popup_menu_trigger" weight="quiet" size="small" type="button" aria-expanded="false">{{ part.label }}</CdxButton>
            <span v-else class="popup_mainlink" v-html="part.html"></span>
            <ul class="popup_menu">
                <template v-for="(row, i) in part.rows" :key="i">
                    <li v-if="row.divider" role="separator"><hr></li>
                    <li v-else :class="row.kind" v-html="row.html"></li>
                </template>
            </ul>
        </div>
        <span v-else class="popup-nav-item" v-html="part.html"></span>
    </template>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { CdxButton, Vue } from "./runtime.ts";

export default Vue.defineComponent({
    components: { CdxButton },
    props: {
        parts: { type: Array as PropType<{ html: string; label?: string; rows?: { divider: boolean; kind: string; html: string }[] }[]>, required: true },
    },
});
</script>
