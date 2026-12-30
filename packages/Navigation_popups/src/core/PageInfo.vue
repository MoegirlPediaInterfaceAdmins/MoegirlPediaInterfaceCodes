<template>
    <div class="popup-page-info">
        <span v-for="(item, index) in items" :key="index" v-html="item"></span>
    </div>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    props: { items: { type: Array as PropType<string[]>, required: true } },
});
</script>
