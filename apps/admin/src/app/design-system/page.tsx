import type { Metadata } from "next";

import {
  Button,
  Input,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Badge,
} from "@/components/ui";

import { DialogDemo } from "./dialog-demo";

import { notFound } from "next/navigation";

export const metadata: Metadata = {
  title: "Design System",
};

export default function DesignSystemPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }
  
  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 p-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">
          Baglu Design System
        </h1>

        <p className="text-admin-text-secondary">
          Biblioteca de componentes administrativos.
        </p>
      </header>

      <section className="space-y-6 rounded-admin-xl border border-admin-border bg-admin-surface p-6 shadow-admin-md">
        <h2 className="text-xl font-semibold">
          Button
        </h2>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold">
            Variantes
          </h3>

          <div className="flex flex-wrap gap-3">
            <Button variant="primary">
              Novo produto
            </Button>

            <Button variant="secondary">
              Cancelar
            </Button>

            <Button variant="danger">
              Excluir produto
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold">
            Tamanhos
          </h3>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">
              Default
            </Button>

            <Button variant="primary" size="compact">
              Compact
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold">
            Desabilitados
          </h3>

          <div className="flex flex-wrap gap-3">
            <Button variant="primary" disabled>
              Salvar produto
            </Button>

            <Button variant="secondary" disabled>
              Cancelar
            </Button>

            <Button variant="danger" disabled>
              Excluir produto
            </Button>
          </div>
        </div>
      </section>

      <section className="space-y-6 rounded-admin-xl border border-admin-border bg-admin-surface p-6 shadow-admin-md">
        <h2 className="text-xl font-semibold">
          Input
        </h2>

        <div className="grid gap-6 sm:grid-cols-2">
          <Input
            id="product-name"
            label="Nome do produto"
            placeholder="Digite o nome do produto"
            required
          />

          <Input
            id="product-sku"
            label="SKU"
            placeholder="NIKE-AM-001"
            description="Código único do produto."
          />

          <Input
            id="product-price"
            label="Preço"
            type="number"
            defaultValue={-150}
            error="O preço não pode ser negativo."
          />

          <Input
            id="product-code"
            label="Código do produto"
            defaultValue="PROD-001"
            disabled
          />

          <Input
            id="email"
            label="E-mail"
            type="email"
            placeholder="email@exemplo.com"
          />

          <Input
            id="password"
            label="Senha"
            type="password"
            placeholder="Digite sua senha"
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">
          Card
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Total de produtos</CardTitle>

              <CardDescription>
                Produtos cadastrados na loja.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <strong className="text-4xl tracking-tight">
                128
              </strong>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Estoque total</CardTitle>

              <CardDescription>
                Unidades disponíveis.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <strong className="text-4xl tracking-tight">
                346
              </strong>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Gerenciamento de produtos</CardTitle>

            <CardDescription>
              Organize os produtos do seu catálogo.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <p className="text-sm">
              Cadastre novos produtos e mantenha seu
              estoque atualizado.
            </p>
          </CardContent>

          <CardFooter>
            <Button variant="primary">
              Novo produto
            </Button>

            <Button variant="secondary">
              Ver produtos
            </Button>
          </CardFooter>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">
          Badge
        </h2>

        <Card>
          <CardHeader>
            <CardTitle>Estados dos produtos</CardTitle>

            <CardDescription>
              Indicadores visuais de status.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <Badge>Oculto</Badge>

              <Badge variant="success">
                Ativo
              </Badge>

              <Badge variant="warning">
                Estoque baixo
              </Badge>

              <Badge variant="danger">
                Esgotado
              </Badge>
            </div>

            <div className="divide-y divide-admin-border">
              <div className="flex items-center justify-between gap-3 py-3">
                <span>Nike Air Max</span>
                <Badge variant="success">Disponível</Badge>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <span>Adidas Campus</span>
                <Badge variant="warning">Estoque baixo</Badge>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <span>New Balance 550</span>
                <Badge variant="danger">Esgotado</Badge>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <span>Puma Suede</span>
                <Badge>Oculto</Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">
          Dialog
        </h2>

        <Card>
          <CardHeader>
            <CardTitle>Confirmação de ações</CardTitle>

            <CardDescription>
              Modais para operações administrativas.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <DialogDemo />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}