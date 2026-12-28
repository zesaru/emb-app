"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import cancelCompensatorio from "@/actions/cancel-compensatorio"
import cancelVacation from "@/actions/cancel-vacation"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { supabase } from "@/lib/supabase"

type CancelRequestButtonProps = {
  requestId: string
  ownerId: string
  isPending: boolean
} & ({ resource: "vacation"; revision: number } | { resource: "compensatorio"; revision?: never })

export function CancelRequestButton({
  requestId,
  ownerId,
  isPending,
  resource,
  revision,
}: CancelRequestButtonProps) {
  const router = useRouter()
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [hasRevisionConflict, setHasRevisionConflict] = useState(false)
  const [isSubmitting, startTransition] = useTransition()

  useEffect(() => {
    let mounted = true
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setCurrentUserId(data.user?.id ?? null)
    })
    return () => {
      mounted = false
    }
  }, [])

  if (!isPending || !currentUserId || currentUserId !== ownerId) {
    return null
  }

  const handleConfirm = () => {
    startTransition(async () => {
      const response = resource === "vacation"
        ? await cancelVacation(requestId, revision)
        : await cancelCompensatorio(requestId)

      if (response?.success) {
        toast.success("Solicitud cancelada.")
        setOpen(false)
      } else {
        toast.error(response?.error || "No se pudo cancelar la solicitud.")
        if (resource === "vacation" && "conflict" in response && response.conflict) {
          setHasRevisionConflict(true)
          setOpen(false)
          router.refresh()
        }
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={hasRevisionConflict}
          className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
        >
          Cancelar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>¿Cancelar esta solicitud?</DialogTitle>
          <DialogDescription>
            Esta acción no se puede deshacer. La solicitud quedará marcada como cancelada
            y ya no podrá ser aprobada.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
            Volver
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={isSubmitting}>
            {isSubmitting ? "Cancelando..." : "Sí, cancelar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
