<template>
    <CdxButton type="button" weight="quiet" action="progressive" :class="buttonClass" @[event]="activate">
        {{ label }}
    </CdxButton>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { CdxButton, Vue } from "./runtime.ts";

export default Vue.defineComponent({
    components: { CdxButton },
    props: {
        label: { type: String, required: true },
        buttonClass: { type: String, required: true },
        event: { type: String, required: true },
        activate: { type: Function as PropType<(event: MouseEvent) => void | Promise<void>>, required: true },
    },
});
</script>
