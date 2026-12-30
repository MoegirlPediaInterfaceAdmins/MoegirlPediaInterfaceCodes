<template>
    <h2 v-if="heading">{{ heading }}</h2>
    <template v-for="(link, index) in links" :key="index">
        <template v-if="index">{{ separator }}</template>
        <span class="popup-list-link" v-html="link"></span>
    </template>
    <span v-if="more" class="popup-list-more">{{ more }}</span>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    props: {
        links: { type: Array as PropType<string[]>, required: true },
        heading: String,
        more: String,
        separator: String,
    },
});
</script>
