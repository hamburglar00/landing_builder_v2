import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildLandingConfig, template9PasswordEditorEnabled } from "../lib/landing/buildLandingConfig";
import { DEFAULT_CONFIG } from "../lib/landing/mocks";
import {
  switchLandingTemplate,
  withCurrentTemplateSnapshot,
} from "../lib/landing/templateVariants";
import type { LandingThemeConfig } from "../lib/landing/types";

function baseConfig(patch: Partial<LandingThemeConfig> = {}): LandingThemeConfig {
  return {
    ...DEFAULT_CONFIG,
    ...patch,
    leadCapture: {
      ...DEFAULT_CONFIG.leadCapture,
      ...(patch.leadCapture ?? {}),
      fields: {
        ...DEFAULT_CONFIG.leadCapture.fields,
        ...(patch.leadCapture?.fields ?? {}),
      },
    },
  };
}

test("restaura la configuracion visual independiente de cada plantilla", () => {
  const template2 = baseConfig({
    template: "template2",
    titleLine1: "Titulo template 2",
    ctaText: "CTA template 2",
    ctaDestination: "whatsapp",
    emailCaptureEnabled: true,
  });

  const template5 = {
    ...switchLandingTemplate(template2, "template5"),
    template5Live: {
      ...DEFAULT_CONFIG.template5Live!,
      titleText: "Titulo template 5",
      subtitleText: "Subtitulo template 5",
    },
    ctaDestination: "atrio" as const,
  };

  const restoredTemplate2 = switchLandingTemplate(template5, "template2");

  assert.equal(restoredTemplate2.template, "template2");
  assert.equal(restoredTemplate2.titleLine1, "Titulo template 2");
  assert.equal(restoredTemplate2.ctaText, "CTA template 2");
  assert.equal(restoredTemplate2.emailCaptureEnabled, true);
  assert.equal(restoredTemplate2.ctaDestination, "whatsapp");
  assert.equal(
    restoredTemplate2.templateConfigs?.template5?.template5Live?.titleText,
    "Titulo template 5",
  );
});

test("la clave elegida queda apagada por defecto y se guarda solo para T9", () => {
  const t9 = switchLandingTemplate(baseConfig(), "template9");
  assert.equal(t9.template9PlayerPasswordEnabled, false);
  const enabled = withCurrentTemplateSnapshot({ ...t9, template9PlayerPasswordEnabled: true });
  assert.equal(enabled.templateConfigs?.template9?.template9PlayerPasswordEnabled, true);
  const t7 = switchLandingTemplate(enabled, "template7");
  assert.equal(t7.template9PlayerPasswordEnabled, false);
  assert.equal(switchLandingTemplate(t7, "template9").template9PlayerPasswordEnabled, true);
});

test("el snapshot de guardado incluye la plantilla activa actual", () => {
  const config = baseConfig({
    template: "template5",
    template5Live: {
      ...DEFAULT_CONFIG.template5Live!,
      titleText: "Live actualizado",
    },
  });

  const saved = withCurrentTemplateSnapshot(config);

  assert.equal(
    saved.templateConfigs?.template5?.template5Live?.titleText,
    "Live actualizado",
  );
});

test("ambos editores usan el permiso de compilación de T9, incluso al restaurar una variante", t => {
  for (const page of ["admin/landings", "dashboard/landing"]) {
    const source = readFileSync(new URL("../app/(panel)/" + page + "/[id]/editar/page.tsx", import.meta.url), "utf8");
    assert.equal(source.match(/\ballowTemplate9PlayerPassword\b/g)?.length, 1, page);
    assert.match(source, /<LandingEditorForm\s+allowTemplate9PlayerPassword=\{template9PasswordEditorEnabled\(\)\}/, page);
  }
  const original = process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED;
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED;
    else process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED = original;
  });
  const saved = withCurrentTemplateSnapshot(baseConfig({ template: "template9", template9PlayerPasswordEnabled: true }));
  const t7 = switchLandingTemplate(saved, "template7");
  const restored = switchLandingTemplate(t7, "template9");
  for (const value of [undefined, "false", "1", "true"]) {
    if (value === undefined) delete process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED;
    else process.env.NEXT_PUBLIC_TEMPLATE9_PLAYER_PASSWORD_ENABLED = value;
    assert.equal(template9PasswordEditorEnabled(), value === "true");
    for (const config of [t7, restored]) {
      const payload = buildLandingConfig({ id: "", name: "test", comment: "", pixelId: "", postUrl: "", landingTag: "", config });
      assert.equal(Boolean(payload.template7Capture?.playerPassword), config === restored && value === "true");
    }
  }
});
