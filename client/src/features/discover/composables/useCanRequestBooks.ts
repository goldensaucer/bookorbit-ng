import { computed } from 'vue'
import { Permission } from '@bookorbit/types'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import { useBookRequestVisibility } from '@/features/book-requests/composables/useBookRequestVisibility'

/** Whether a suggestion can offer the viewer a way to request it. */
export function useCanRequestBooks() {
  const { hasPermission } = usePermissions()
  const { showBookRequests } = useBookRequestVisibility()
  return computed(() => hasPermission(Permission.BookRequestAccess) && showBookRequests.value)
}
