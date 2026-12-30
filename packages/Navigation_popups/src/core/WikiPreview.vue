<template>
    <div class="popup-wiki-content" v-html="html"></div>
</template>

<script lang="ts">
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    props: { html: { type: String, required: true } },
});
</script>
