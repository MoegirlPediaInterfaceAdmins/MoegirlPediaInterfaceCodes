<template>
    <div class="popup_history_wrap">
        <table class="popup_history_table">
            <tbody>
                <template v-for="(row, index) in rows" :key="index">
                    <tr v-if="row.day"><td colspan="4"><span class="popup_history_date">{{ row.day }}</span></td></tr>
                    <tr :class="index % 2 ? 'popup_history_row_odd' : 'popup_history_row_even'">
                        <td v-html="row.actions"></td>
                        <td><a :href="row.url">{{ row.time }}</a></td>
                        <td><b v-if="row.minorTitle">小 </b><a :href="row.target">{{ row.label }}</a></td>
                        <td v-html="row.summary"></td>
                    </tr>
                </template>
            </tbody>
        </table>
    </div>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    props: {
        rows: { type: Array as PropType<{
            day: string;
            actions: string;
            url: string;
            time: string;
            minorTitle: boolean;
            target: string;
            label: string;
            summary: string;
        }[]>, required: true },
    },
});
</script>
