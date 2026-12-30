<template>
    <div v-if="items.length" class="popup-profile">
        <template v-for="(item, index) in items" :key="index">
            <CdxMessage v-if="item.kind === 'warning'" type="warning" inline>{{ item.text }}</CdxMessage>
            <component :is="chip" v-else-if="item.kind === 'group'" :class="{ 'popup-global-group': item.global, 'popup-group-fallback': chip === 'span' }">{{ item.text }}</component>
            <span v-else :class="'popup-profile-' + item.kind">{{ item.text }}</span>
        </template>
    </div>
</template>

<script lang="ts">
import type { PropType } from "vue";
import { CdxInfoChip, CdxMessage, Vue } from "./runtime.ts";

import type { ProfileItem } from "./profile.ts";

export default Vue.defineComponent({
    components: { CdxMessage },
    setup: () => ({ chip: CdxInfoChip }),
    props: { items: { type: Array as PropType<ProfileItem[]>, required: true } },
});
</script>
