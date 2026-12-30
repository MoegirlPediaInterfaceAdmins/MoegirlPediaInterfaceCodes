<template>
    <a :id="'popupImageLink' + number"><img :id="'popupImg' + number" alt="" style="display: none"></a>
</template>

<script lang="ts">
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    props: { number: { type: Number, required: true } },
});
</script>
