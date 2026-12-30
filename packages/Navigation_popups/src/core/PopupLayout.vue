<template>
    <div v-for="slot in slots" :id="slot.id" :key="slot.id" :class="slot.className">
        <div v-for="child in slot.children" :id="child.id" :key="child.id" :class="child.className"></div>
    </div>
</template>

<script lang="ts">
import type { PropType } from "vue";
import type { PopupSlot } from "./content.ts";
import { Vue } from "./runtime.ts";

export default Vue.defineComponent({
    name: "PopupLayout",
    props: { slots: { type: Array as PropType<PopupSlot[]>, required: true } },
});
</script>
