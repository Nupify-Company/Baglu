"use client";

import { useState } from "react";

import { Button, Dialog } from "@/components/ui";

export function DialogDemo() {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  function handleConfirm() {
    setConfirmed(true);
    setOpen(false);
  }

  return (
    <div className="space-y-4">
      <Button
        variant="danger"
        onClick={() => {
          setConfirmed(false);
          setOpen(true);
        }}
      >
        Excluir produto
      </Button>

      <p
        role="status"
        className="text-sm text-admin-success"
      >
        {confirmed && "Exclusão confirmada com sucesso."}
      </p>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Excluir produto?"
        description="Tem certeza de que deseja excluir este produto? Essa ação não poderá ser desfeita."
        footer={
          <>
            <Button
              autoFocus
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>

            <Button
              variant="danger"
              onClick={handleConfirm}
            >
              Confirmar exclusão
            </Button>
          </>
        }
      />
    </div>
  );
}
