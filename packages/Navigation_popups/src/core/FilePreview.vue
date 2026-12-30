<template>
    <div v-if="alt" class="popup-file-alt"><b>{{ altLabel }}</b>{{ space }}{{ alt }}</div>
    <WikiPreview v-if="description" :html="description" />
    <div v-if="url" class="popup-file-source">{{ source }}: <a :href="url">{{ linkLabel }}</a></div>
</template>

<script lang="ts">
import { utfSpace } from "./utfspace.ts";
import { Vue } from "./runtime.ts";
import WikiPreview from "./WikiPreview.vue";

export default Vue.defineComponent({
    components: { WikiPreview },
    setup: () => ({ space: utfSpace }),
    props: {
        alt: String,
        altLabel: String,
        description: String,
        url: String,
        source: String,
        linkLabel: String,
    },
});
</script>
