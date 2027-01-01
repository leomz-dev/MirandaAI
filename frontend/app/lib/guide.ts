import type { View } from "./types";
import { guideSizes } from "./guide-sizes.ts";

// Contenido de la Guía de uso. Aquí solo hay texto: la pantalla está en components/UsageGuide.tsx.
// Lo que va entre «» es un rótulo real de la aplicación y se dibuja como un botón.
// `tests/guide.test.mjs` falla si alguno deja de existir: al cambiar un nombre, se cambia también aquí.

export type GuideTopic = "inicio" | "proyecto" | "ambientes" | "acabados" | "render" | "precios" | "presentar" | "emitir"
  | "guardado" | "cuenta" | "avisos" | "glosario" | "limites" | "administrar";
/** Pantalla a la que lleva el botón del capítulo. */
export type GuideTarget = "projects" | "measures" | "materials" | "visual" | "quote" | "issued" | "catalog" | "settings" | "account";
export type GuideImage = { src: string; alt: string; width: number; height: number };
export type GuideRow = { term: string; text: string; see?: GuideTopic };
export type GuideSection = {
  id: string;
  title: string;
  text?: string;
  steps?: string[];
  points?: string[];
  rows?: GuideRow[];
  /** «Ten en cuenta»: lo que más confunde o no tiene vuelta atrás. */
  note?: string;
  image?: GuideImage;
  /** Otras palabras con las que alguien lo buscaría. No se muestran. */
  words?: string;
};
export type GuideGroup = "recorrido" | "consulta" | "administracion";
export type GuideChapter = {
  id: GuideTopic;
  group: GuideGroup;
  title: string;
  summary: string;
  go?: GuideTarget[];
  sections: GuideSection[];
};

export const guideGroups: Record<GuideGroup, string> = {
  recorrido: "Tu primera cotización",
  consulta: "Para consultar",
  administracion: "Solo administradores",
};

/** Capturas de la aplicación con un proyecto ficticio. Se regeneran con `npm run guide:images`. */
const picture = (name: string, alt: string): GuideImage => {
  const [width, height] = guideSizes[name] ?? [3, 2];
  return { src: `/guia/${name}.webp`, width, height, alt };
};
export const guideImages = {
  inicio: picture("inicio", "Pantalla de Inicio con el botón Nuevo proyecto y las visitas recientes"),
  proyecto: picture("proyecto", "Ventana Crear proyecto con el nombre, el cliente, la ciudad, el tipo de proyecto y las fechas"),
  medidas: picture("medidas", "Medidas de una sala: ancho, largo, altura del muro y el área calculada de piso y muros"),
  plano: picture("plano", "Plano de un apartamento con sus áreas y el avance de cada una"),
  acabados: picture("acabados", "Acabados base de una cocina: el piso de todo el proyecto, sus propias paredes y el cielo raso"),
  comparar: picture("comparar", "Comparación de dos pisos con su foto, sus medidas y su valor"),
  render: picture("render", "Un render junto a la foto de partida, con el botón Usar en la presentación"),
  cotizacion: picture("cotizacion", "Cotización del proyecto con los ambientes, la fecha de ejecución, el descuento y el IVA"),
  presentacion: picture("presentacion", "Presentación a pantalla completa con la imagen de la sala y sus acabados"),
  emitir: picture("emitir", "Confirmación para emitir la cotización con el cliente, el proyecto, la fecha y el total"),
  precios: picture("precios", "Precios de una referencia del catálogo por ciudad, con sus fechas"),
} satisfies Record<string, GuideImage>;

const chapters: GuideChapter[] = [
  {
    id: "inicio", group: "recorrido", title: "Antes de empezar", go: ["projects"],
    summary: "Qué hace el cotizador, qué tipo de proyecto elegir y qué llevar a la visita.",
    sections: [
      {
        id: "recorrido", title: "El recorrido completo", image: guideImages.inicio,
        text: "Con el cotizador registras la visita, eliges los acabados con el cliente, le muestras cómo quedaría y le entregas una cotización en PDF.",
        steps: [
          "Crea el proyecto con los datos del cliente.",
          "Mide cada ambiente o, en Obra gris, toca sus áreas en el plano.",
          "Elige los acabados con el cliente.",
          "Si quieres, genera un render para que vea el resultado.",
          "Indica la fecha de ejecución y presenta la propuesta.",
          "Cuando el cliente esté de acuerdo, emite la cotización oficial.",
        ],
        note: "No tienes que terminar en una sola visita. Todo se guarda solo y puedes retomarlo donde ibas.",
      },
      {
        id: "tipos", title: "¿Remodelación u Obra gris?",
        rows: [
          { term: "Remodelación", text: "El espacio ya existe y lo mides tú. Cada acabado se cobra por m², por metro lineal o por unidad." },
          { term: "Obra gris", text: "Es un apartamento de una constructora que está en la lista. Eliges su metraje y trabajas sobre el plano. Piso, muros, pintura y cielo raso tienen un precio cerrado por metraje; lo demás se cobra aparte." },
        ],
      },
      {
        id: "llevar", title: "Qué llevar a la visita",
        points: [
          "El nombre del cliente y la ciudad de la obra.",
          "En Remodelación, un metro para medir el ancho, el largo y la altura de cada ambiente.",
          "En Obra gris, la constructora, el proyecto y el metraje del apartamento.",
          "Un celular o una tableta para tomar una foto de cada espacio.",
          "La fecha aproximada en que empezaría la obra: de ella dependen los precios.",
        ],
      },
    ],
  },
  {
    id: "proyecto", group: "recorrido", title: "Crear el proyecto", go: ["projects"],
    summary: "Los datos que hacen falta y cómo corregirlos después.",
    sections: [
      {
        id: "crear", title: "Paso a paso", image: guideImages.proyecto,
        words: "nuevo registrar visita",
        steps: [
          "En Inicio o en Proyectos, pulsa «Nuevo proyecto».",
          "Escribe el «Nombre del proyecto», el «Cliente» y la «Ciudad».",
          "Elige el «Tipo de proyecto»: «Remodelación» u «Obra gris».",
          "Si es Obra gris, selecciona también la «Constructora», el «Proyecto de la constructora» y el «Metraje».",
          "Revisa la «Fecha de visita». Si ya la sabes, añade la «Fecha prevista de ejecución»; si no, la pones al cotizar.",
          "Pulsa «Crear proyecto».",
        ],
        note: "La ciudad y la fecha de ejecución deciden los precios. Compruébalas antes de presentar valores.",
      },
      {
        id: "corregir", title: "Cambiar los datos después",
        words: "modificar corregir nombre dirección",
        text: "Abre el proyecto y despliega «Editar datos del proyecto», debajo de su nombre.",
        points: [
          "Si cambias la ciudad o la fecha, los valores se calculan otra vez.",
          "Si lo pasas a Obra gris, el cambio se guarda cuando eliges el metraje.",
          "Las cotizaciones que ya emitiste no cambian.",
        ],
      },
    ],
  },
  {
    id: "ambientes", group: "recorrido", title: "Ambientes y medidas", go: ["measures"],
    summary: "En Remodelación mides cada espacio. En Obra gris lo tocas en el plano.",
    sections: [
      {
        id: "medir", title: "En Remodelación: medir", image: guideImages.medidas,
        words: "dimensiones metros tamaño vanos",
        steps: [
          "Abre el proyecto. El primer ambiente ya está creado; para otro, pulsa «Añadir ambiente».",
          "En «Medidas y condiciones», elige el «Espacio a intervenir».",
          "Escribe el «Ancho», el «Largo» y la «Altura del muro» en metros. Sirven la coma y el punto.",
          "Marca los puntos hidráulicos, el estado del piso y la iluminación.",
          "Pulsa «Continuar con foto y materiales».",
        ],
        note: "Las paredes se calculan como cuatro muros completos, sin descontar puertas ni ventanas. Si hace falta descontarlas, ajusta la cantidad del enchape.",
      },
      {
        id: "plano", title: "En Obra gris: tocar el plano", image: guideImages.plano,
        steps: [
          "En «Plano del apartamento», toca un área: cocina, sala, baño…",
          "Debajo se abren sus acabados. No tienes que medir nada.",
          "Al terminar, pulsa «Seguir con» para pasar a la siguiente área, o vuelve al plano y toca otra.",
        ],
        note: "Si el metraje no tiene plano o sus áreas no están marcadas, elige el área en la lista que aparece debajo.",
      },
      {
        id: "avance", title: "Qué significa el avance de cada ambiente",
        rows: [
          { term: "«Sin empezar»", text: "Todavía no tiene medidas ni acabados." },
          { term: "«En proceso»", text: "Falta algo, y lo dice al lado: medidas, piso, muros…" },
          { term: "«Listo»", text: "En Remodelación, tiene las medidas y al menos un acabado. En Obra gris, tiene piso, muros y cielo raso." },
        ],
        note: "Si no se va a tocar el cielo raso, marca «Sin intervención»: también cuenta como elegido.",
      },
    ],
  },
  {
    id: "acabados", group: "recorrido", title: "Elegir los acabados", go: ["materials"],
    summary: "Piso y paredes una sola vez para todo el proyecto; lo demás, por ambiente.",
    sections: [
      {
        id: "elegir", title: "Paso a paso", image: guideImages.acabados,
        words: "materiales productos baldosa cerámica porcelanato pintura lámpara mueble baño",
        steps: [
          "Abre el ambiente y entra en «Foto y materiales». En Obra gris, la pestaña se llama «Acabados de» y el nombre del área.",
          "En «Acabados base», elige el piso, las paredes y el cielo raso.",
          "Para muebles, griferías, luces o mesones, pulsa su categoría debajo de los acabados base.",
          "Busca por nombre, acabado o código, y pulsa el botón de la tarjeta: «Usar este piso», «Usar este enchape» o «Elegir referencia».",
          "Revisa «Materiales elegidos». Toca una tarjeta para cambiar la cantidad, la zona o la referencia.",
          "Pulsa «Seguir con» para pasar al siguiente ambiente, o «Ver la cotización».",
        ],
      },
      {
        id: "compartidos", title: "El piso y las paredes son de todo el proyecto",
        text: "Los eliges una sola vez, en cualquier ambiente, y se aplican a los demás.",
        rows: [
          { term: "Sala, comedor y habitaciones", text: "Llevan siempre el piso y las paredes del proyecto." },
          { term: "Cocina", text: "Lleva el piso del proyecto, pero puede tener sus propias paredes." },
          { term: "Baños y zona de labores", text: "Reciben los del proyecto y pueden cambiar el piso y las paredes." },
          { term: "Cielo raso", text: "Se elige en cada ambiente." },
        ],
        note: "Si cambias el piso en la sala, cambia en todo el proyecto. Cada fila dice si lo elegido es de todos o «Solo en este ambiente».",
      },
      {
        id: "cantidades", title: "Cantidades y zonas",
        points: [
          "En Remodelación, el área sale de las medidas: el piso es ancho por largo, y las paredes, la suma de los cuatro muros por la altura.",
          "En «Cobertura» puedes elegir solo una parte: una pared, hasta la altura del enchape o una franja.",
          "«Dividir superficie» reparte un piso o una pared entre dos referencias.",
          "«Estucado liso» cubre los muros que no llevan enchape.",
          "En muebles, griferías, luces y mesones, escribe la «Cantidad» y la «Zona de aplicación».",
          "En Obra gris, el piso, los muros y el cielo raso no piden cantidad: su precio sale del metraje.",
        ],
      },
      {
        id: "cambiar", title: "Cambiar, añadir o quitar",
        words: "borrar eliminar reemplazar agregar material",
        points: [
          "Para cambiar un piso o un enchape, pulsa «Cambiar» en su fila y elige otra referencia.",
          "Para usar dos en el mismo ambiente, pulsa «Añadir otro».",
          "Para quitar un producto, toca su tarjeta en «Materiales elegidos» y pulsa «Quitar».",
        ],
        note: "Quitar el piso en la sala lo quita de todo el proyecto. Quitarlo en un baño solo afecta a ese baño.",
      },
      {
        id: "comparar", title: "Comparar dos referencias con el cliente", image: guideImages.comparar,
        steps: [
          "En «Acabados base», pulsa el botón para elegir o cambiar el piso o el enchape.",
          "Pulsa «Comparar» en dos tarjetas. Verás juntas sus fotos, sus medidas y, si hay precio, su valor.",
          "Cuando decidan, pulsa «Elegir acabado» en la que prefieran.",
        ],
      },
    ],
  },
  {
    id: "render", group: "recorrido", title: "Mostrar cómo quedaría", go: ["visual"],
    summary: "Un render con IA del espacio con los acabados elegidos. Es opcional.",
    sections: [
      {
        id: "generar", title: "Generar un render", image: guideImages.render,
        words: "imagen 3d inteligencia artificial diseño",
        steps: [
          "Elige primero los acabados del ambiente y abre «Render con IA».",
          "Elige la imagen de partida: una foto del espacio o, en Obra gris, una vista del plano en «Punto de vista».",
          "Comprueba «Lo que se aplicará». Si falta algo, pulsa «Cambiar productos».",
          "Si quieres precisar algo, escríbelo en «Indicaciones para la IA».",
          "Pulsa «Generar render». Suele tardar uno o dos minutos y puedes seguir trabajando.",
          "Si te gusta, pulsa «Usar en la presentación». Solo así lo verá el cliente.",
        ],
        note: "Cada render gasta saldo de la empresa y hay un tope. Genera los que vayas a mostrar.",
      },
      {
        id: "foto", title: "Cómo tomar una buena foto",
        points: [
          "De frente, con luz y sin personas.",
          "Que se vean el piso, las paredes y el techo.",
          "En JPG o PNG de hasta 12 MB. Caben 6 fotos por ambiente.",
          "Pide permiso al cliente: la foto y las imágenes de los productos se envían a OpenAI para crear el render.",
        ],
      },
      {
        id: "desactualizado", title: "Por qué un render deja de mostrarse",
        text: "El render muestra los acabados que había al crearlo. Si cambias alguno, deja de aparecer en la presentación para que el cliente no vea algo distinto de lo que se le cotiza. Genera otro y pulsa de nuevo «Usar en la presentación».",
        note: "Es una imagen de referencia. Los colores, las medidas y los detalles finales pueden variar: díselo al cliente.",
      },
    ],
  },
  {
    id: "precios", group: "recorrido", title: "Precios, descuento e IVA", go: ["quote"],
    summary: "De qué depende cada valor y qué cubre el precio por metraje.",
    sections: [
      {
        id: "dependen", title: "De qué depende el precio", image: guideImages.cotizacion,
        words: "tarifa valor costo flete ciudad",
        text: "De la ciudad del proyecto y de la fecha prevista de ejecución, no de la fecha de hoy. Son precios a todo costo: no se suman transporte ni otros cargos.",
        steps: [
          "En el proyecto, abre «Cotización».",
          "En «Fecha y condiciones», elige la fecha y pulsa «Usar esta fecha».",
          "Para corregirla, pulsa «Cambiar la fecha». Los valores se calculan solos.",
        ],
      },
      {
        id: "cobro", title: "Cómo se cobra cada proyecto",
        rows: [
          { term: "Remodelación", text: "Cada acabado por su cantidad: m², metros lineales o unidades." },
          { term: "Obra gris, por metraje", text: "Piso, muros, enchape, pintura y cielo raso. Cada uno se cobra para todo el apartamento, aunque lo elijas en una sola área. Si las áreas llevan acabados distintos, se cobra el de mayor precio." },
          { term: "Obra gris, aparte", text: "Muebles, griferías, luces, mesones y demás productos, por cantidad." },
        ],
        note: "Solo se cobra lo que hayas elegido. En Obra gris, la pintura va con el «Estucado liso».",
      },
      {
        id: "condiciones", title: "Descuento e IVA",
        words: "impuesto rebaja promoción",
        steps: [
          "Despliega «Descuento e IVA».",
          "En «Descuento», elige «Porcentaje (%)» o «Monto fijo» y escribe el valor.",
          "Marca «Incluir IVA» si corresponde. Propone el 19 % y puedes cambiarlo.",
        ],
        points: [
          "El descuento se resta antes de calcular el IVA.",
          "Quedan guardados con el proyecto.",
          "Si no marcas el IVA, la cotización dice «No incluye IVA.»",
        ],
      },
      {
        id: "prueba", title: "Si aparece «Precios de prueba»",
        words: "validez comercial",
        text: "Alguno de los valores no es real todavía. El aviso sale en la pantalla y también en el PDF.",
        note: "No envíes ese PDF como una oferta. Pide a un administrador que cargue el precio real.",
      },
    ],
  },
  {
    id: "presentar", group: "recorrido", title: "Presentar al cliente", go: ["quote"],
    summary: "La propuesta a pantalla completa, con o sin precios.",
    sections: [
      {
        id: "pasos", title: "Paso a paso", image: guideImages.presentacion,
        words: "mostrar propuesta diapositivas",
        steps: [
          "En el proyecto, abre «Cotización».",
          "En «Ambientes de la propuesta», revisa que ningún ambiente tenga un aviso. Toca uno para corregirlo.",
          "Pulsa «Presentar al cliente».",
          "Avanza con «Siguiente», con las flechas del teclado o deslizando el dedo. Toca una foto para verla en grande.",
          "Al final, pulsa «Terminar la presentación».",
        ],
        note: "Presentar no envía ni fija nada. Puedes cambiar acabados con el cliente y presentar otra vez.",
      },
      {
        id: "que-ve", title: "Qué ve el cliente",
        points: [
          "Una portada con su nombre y los datos del proyecto.",
          "Cada ambiente, con su render o su foto, y los acabados elegidos.",
          "El resumen con el valor total.",
          "Los próximos pasos.",
        ],
      },
      {
        id: "sin-precios", title: "Mostrarla sin valores",
        text: "Pulsa «Presentar sin precios». Sirve cuando aún no hay fecha, falta algún precio o el cliente solo quiere ver los acabados.",
      },
      {
        id: "avisos", title: "Si aparece «Antes de presentar»",
        text: "Hay algo que el cliente no vería bien: cambios sin guardar, un ambiente que no cargó o un render que ya no corresponde. Lo mejor es revisarlo primero. Si no es importante, pulsa «Presentar de todas formas».",
      },
    ],
  },
  {
    id: "emitir", group: "recorrido", title: "Emitir y entregar", go: ["quote", "issued"],
    summary: "La cotización oficial, con número y PDF. No se puede deshacer.",
    sections: [
      {
        id: "pasos", title: "Paso a paso", image: guideImages.emitir,
        words: "emisión generar imprimir enviar correo whatsapp oficial",
        steps: [
          "En «Emitir la cotización oficial», pulsa «Ver el documento» y revísalo.",
          "Pulsa «Emitir cotización».",
          "Comprueba el cliente, la fecha, el descuento, el IVA y el total, y confirma.",
          "Pulsa «Abrir PDF oficial», descárgalo y envíaselo al cliente.",
        ],
        note: "Una cotización emitida no se puede modificar ni borrar. Emítela cuando el cliente esté de acuerdo.",
      },
      {
        id: "cambios", title: "Si algo cambia después",
        words: "modificar corregir editar borrar anular eliminar cotización emitida",
        text: "Cambia los acabados o las condiciones y emite otra cotización. La anterior se conserva con los valores de ese día.",
      },
      {
        id: "encontrar", title: "Dónde encontrarla",
        words: "buscar historial emitida pdf",
        text: "En Cotizaciones, abre «Emitidas» y búscala por cliente, proyecto o número. También está en el proyecto, al final de «Cotización».",
      },
    ],
  },
  {
    id: "guardado", group: "consulta", title: "Guardado y conexión", go: ["projects"],
    summary: "Qué se guarda solo, qué pasa sin internet y qué hacer si hay dos versiones.",
    sections: [
      {
        id: "solo", title: "Todo se guarda solo",
        text: "En los proyectos no hay botón de guardar. Fíjate en el aviso antes de cerrar la página:",
        rows: [
          { term: "«Cambios guardados»", text: "Puedes cerrar tranquilo." },
          { term: "«Guardando…»", text: "Espera unos segundos." },
          { term: "«Falta completar un dato»", text: "Completa el campo marcado para que se guarde." },
          { term: "«Sin guardar todavía»", text: "El cambio sigue en este dispositivo y se intentará de nuevo." },
        ],
      },
      {
        id: "sin-internet", title: "Si te quedas sin internet",
        words: "señal wifi datos offline",
        points: [
          "Sigue trabajando en el proyecto que tienes abierto. Los cambios quedan en este dispositivo y se envían al volver la conexión.",
          "No cierres sesión ni borres los datos del navegador hasta que diga «Cambios guardados».",
          "Para subir fotos, generar renders, calcular valores y emitir sí necesitas conexión.",
        ],
      },
      {
        id: "versiones", title: "Si hay dos versiones",
        words: "conflicto dispositivo celular computador",
        text: "Pasa cuando el mismo proyecto se cambia en dos dispositivos o pestañas. Compara y elige una; la otra se reemplaza.",
        rows: [
          { term: "«Dejar lo de esta pantalla»", text: "Se queda lo que tienes delante." },
          { term: "«Usar lo guardado»", text: "Se carga lo último que se guardó y se descarta lo de esta pantalla." },
        ],
      },
      {
        id: "copias", title: "El menú «Copias y sesión»",
        rows: [
          { term: "«Actualizar proyectos»", text: "Trae los últimos cambios guardados." },
          { term: "«Recuperar cambios de otra pestaña»", text: "Aparece si quedó una copia sin enviar en este navegador." },
          { term: "«Descargar una copia»", text: "Guarda un archivo con tus proyectos. Contiene datos de clientes: no lo compartas." },
          { term: "«Cerrar sesión»", text: "Úsalo siempre que trabajes en un equipo compartido." },
        ],
      },
    ],
  },
  {
    id: "cuenta", group: "consulta", title: "Mi cuenta", go: ["account"],
    summary: "Tus datos, tu contraseña y un resumen de tu trabajo.",
    sections: [
      {
        id: "datos", title: "Tu nombre y teléfono en las cotizaciones",
        words: "asesor perfil celular contacto datos cliente pdf",
        text: "Con tu nombre guardado, las cotizaciones que emitas y su PDF dirán «Tu asesor» con tus datos.",
        steps: [
          "En Mi cuenta, completa tu nombre y, si quieres, tu teléfono.",
          "Revisa en «Así te verá tu cliente» cómo saldrán.",
          "Pulsa «Guardar datos».",
        ],
        note: "Las cotizaciones ya emitidas no cambian. Si no guardas tu nombre, esa línea no sale.",
      },
      {
        id: "contrasena", title: "Cambiar tu contraseña",
        words: "clave seguridad acceso",
        steps: [
          "En Mi cuenta, pulsa «Cambiar contraseña».",
          "Escribe la actual y después la nueva dos veces.",
          "Pulsa «Guardar contraseña».",
        ],
        points: [
          "Si no recuerdas la actual, cierra sesión y pulsa «¿Olvidaste tu contraseña?» en la pantalla de entrada.",
          "El correo con el que entras no se cambia desde aquí.",
        ],
      },
      {
        id: "trabajo", title: "Lo que has hecho y lo que puedes hacer",
        words: "resumen permisos rol estadísticas",
        text: "«Tu trabajo» cuenta tus proyectos y las cotizaciones que has emitido, en total y este mes, y abre la última. «Qué puedes hacer» muestra lo que permite tu rol.",
      },
    ],
  },
  {
    id: "avisos", group: "consulta", title: "Si algo no sale",
    summary: "Los avisos más comunes, qué significan y cómo resolverlos.",
    sections: [
      {
        id: "cotizar", title: "Al cotizar",
        rows: [
          { term: "«sin precio para la ciudad y la fecha de ejecución»", see: "precios",
            text: "No hay un precio cargado para esa ciudad en esa fecha. Revisa que las dos sean correctas. Si lo son, elige otra referencia o pide a un administrador que lo cargue." },
          { term: "«sin precio cerrado por metraje»", see: "presentar",
            text: "Falta el precio de ese metraje. Avisa a un administrador; mientras tanto puedes presentar sin precios." },
          { term: "«faltan las medidas del ambiente»", see: "ambientes",
            text: "Completa el ancho, el largo y la altura. Sin ellas no se calculan el estucado ni el cielo raso." },
          { term: "«falta completar la cantidad o la zona»", see: "acabados",
            text: "Abre el ambiente, toca la tarjeta que dice «Falta completar» y termina los datos." },
          { term: "«la cantidad está en una unidad distinta a la de su precio»", see: "acabados",
            text: "Abre el producto y cambia su «Unidad»." },
          { term: "«cambió en el catálogo, hay que elegirlo de nuevo»", see: "acabados",
            text: "Abre el ambiente, quita el producto y vuelve a elegirlo." },
          { term: "«su valor está por confirmar»",
            text: "El total no incluye ese acabado porque faltan sus medidas o su precio. Resuélvelo antes de emitir." },
          { term: "«Algo cambió mientras confirmabas.»",
            text: "Alguien cambió el proyecto o un precio. Revisa los valores nuevos y vuelve a emitir." },
          { term: "«El PDF todavía se está preparando.»", see: "emitir",
            text: "Espera un minuto y pulsa otra vez «Abrir PDF oficial». La cotización ya está emitida: no la emitas de nuevo." },
        ],
      },
      {
        id: "elegir", title: "Al elegir acabados",
        rows: [
          { term: "«Faltan las medidas del ambiente»", see: "ambientes", text: "Ve a «Medidas y condiciones» y completa el ancho, el largo y la altura." },
          { term: "«El área ya está asignada»", see: "acabados", text: "Ya cubriste toda esa superficie. Cambia la referencia o usa «Dividir superficie»." },
          { term: "«Supera el área disponible»", see: "acabados", text: "Escribiste más metros de los que quedan libres en esa superficie." },
          { term: "«Sin referencias para este ambiente»", text: "El catálogo no tiene productos de ese tipo para ese espacio. Avisa a un administrador." },
          { term: "«Este metraje aún no tiene plano oficial cargado.»", see: "render",
            text: "Puedes seguir: elige el área en la lista. Para el render necesitarás una foto del espacio." },
        ],
      },
      {
        id: "render", title: "Al generar un render",
        rows: [
          { term: "«Elige con el cliente al menos un producto o acabado.»", see: "acabados", text: "El render necesita saber qué mostrar. Elige los acabados primero." },
          { term: "«El filtro de OpenAI no permitió esta imagen.»", see: "render", text: "Usa otra foto, sin personas, o cambia las indicaciones." },
          { term: "«Se alcanzó el tope de gasto en renders.»", text: "Avisa a un administrador. Puedes presentar con la foto del ambiente." },
          { term: "«La generación tardó demasiado y se detuvo.»", text: "Vuelve a intentarlo en unos minutos." },
        ],
      },
      {
        id: "cuenta", title: "Con la conexión y la cuenta",
        words: "clave contraseña entrar ingresar acceso usuario",
        rows: [
          { term: "«Sin conexión.»", see: "guardado", text: "Tus cambios siguen en este dispositivo. No cierres sesión y espera a que vuelva internet." },
          { term: "«Vuelve a iniciar sesión para continuar.»", text: "La sesión venció. Entra otra vez con la misma cuenta y en el mismo dispositivo para no perder cambios." },
          { term: "«¿Olvidaste tu contraseña?»", text: "Púlsalo en la pantalla de entrada: te llega un correo para poner una nueva." },
          { term: "«Acceso retirado»", text: "Tu cuenta ya no está en el equipo. Habla con un administrador." },
        ],
      },
      {
        id: "ayuda", title: "Si nada de esto lo resuelve",
        words: "soporte error problema fallo",
        points: [
          "Toma una captura donde se lea el aviso completo.",
          "Anota el nombre del proyecto, el ambiente y qué estabas haciendo.",
          "Envíaselo a un administrador. No borres los datos del navegador: puede haber cambios sin guardar.",
        ],
      },
    ],
  },
  {
    id: "glosario", group: "consulta", title: "Glosario",
    summary: "Las palabras que usa el cotizador.",
    sections: [
      {
        id: "palabras", title: "Palabras del cotizador",
        rows: [
          { term: "A todo costo", text: "El precio ya lo incluye todo. No se añaden transporte ni otros cargos." },
          { term: "Acabados base", text: "Lo principal de cada ambiente: piso, paredes y cielo raso." },
          { term: "Ambiente", text: "Cada espacio del proyecto: cocina, baño, sala, comedor, habitación o zona de labores." },
          { term: "Cielo raso", text: "El acabado del techo por dentro: estuco o drywall." },
          { term: "Emitir", text: "Convertir la propuesta en una cotización oficial, con número y precios fijos." },
          { term: "Enchape", text: "La baldosa que cubre una pared." },
          { term: "Estucado", text: "El acabado liso de los muros que no llevan enchape." },
          { term: "Fecha de ejecución", text: "Cuándo se haría la obra. Decide qué precios se usan." },
          { term: "Metraje", text: "Los metros cuadrados del apartamento, según la constructora." },
          { term: "Obra gris", text: "Un apartamento que la constructora entrega sin acabados." },
          { term: "Puntos hidráulicos", text: "Las salidas de agua y los desagües del espacio." },
          { term: "Referencia", text: "Un producto del catálogo, con su código, su foto y su precio." },
          { term: "Render", text: "Una imagen creada con IA que muestra cómo quedaría el espacio." },
          { term: "Vigencia", text: "Las fechas entre las que vale un precio." },
        ],
      },
    ],
  },
  {
    id: "limites", group: "consulta", title: "Lo que todavía no hace",
    summary: "Lo que debes resolver por fuera del cotizador.",
    sections: [
      {
        id: "pendiente", title: "Tenlo presente con el cliente",
        points: [
          "No registra la aceptación del cliente ni prepara el contrato.",
          "No envía la cotización: descarga el PDF y compártelo tú.",
          "No registra pagos ni el avance de la obra.",
          "No descuenta puertas ni ventanas de los muros.",
          "En Obra gris, el enchape tiene un solo precio por apartamento, sin importar cuántos baños lo lleven.",
        ],
      },
    ],
  },
  {
    id: "administrar", group: "administracion", title: "Catálogo, planos y equipo", go: ["catalog", "settings"],
    summary: "Precios, referencias, proyectos de obra gris y accesos.",
    sections: [
      {
        id: "precios", title: "Poner y cambiar precios", image: guideImages.precios,
        steps: [
          "En Catálogo, pulsa «Revisar y editar».",
          "Busca la referencia y pulsa «Editar ficha y precios».",
          "Pulsa «Añadir vigencia» y completa la ciudad, la forma de cobro, el precio y las fechas.",
          "Pulsa «Guardar». Las cotizaciones de todo el equipo usan ese precio desde ese momento.",
        ],
        points: [
          "Un precio de prueba deja de serlo al cambiar su valor. Si el valor ya es correcto, pulsa «Es el precio real» y guarda.",
          "Dos vigencias de la misma ciudad no pueden coincidir en fechas.",
        ],
        note: "Si cierras sin guardar, el precio queda en tu borrador y nadie lo usa. Las cotizaciones emitidas no cambian.",
      },
      {
        id: "acabados-base", title: "Poner precio a los acabados base",
        words: "estucado pintura cielo raso drywall metraje obra gris m2 tarifa",
        steps: [
          "En Catálogo, pulsa «Revisar y editar» y después «Precios de acabados base».",
          "Elige «Remodelación» u «Obra gris», la ciudad y, en Obra gris, el metraje.",
          "Escribe el precio de cada acabado y pulsa «Guardar». Las cotizaciones de todo el equipo los usan desde ese momento.",
        ],
        points: [
          "En Remodelación, el estucado y el cielo raso se cobran por m². El piso y el enchape llevan el precio de su referencia.",
          "En Obra gris, cada precio es por todo el apartamento y vale para todos los proyectos de ese metraje.",
          "Un acabado sin precio no se puede cotizar en esas fechas.",
        ],
        note: "Estos precios no quedan en borrador: si cierras sin guardar, se pierden los cambios.",
      },
      {
        id: "referencias", title: "Crear, eliminar y recuperar referencias",
        points: [
          "«Nueva referencia» crea un producto para todo el equipo. Sin precio aparece en el catálogo, pero no se puede cotizar.",
          "El código no se puede cambiar después de crearla.",
          "«Eliminar referencia» deja de ofrecerla. Los ambientes que ya la tienen la conservan y se cotizan igual.",
          "Para traerla de vuelta, pulsa «Ver eliminadas» y después «Recuperar».",
        ],
      },
      {
        id: "obra-gris", title: "Crear un proyecto de obra gris",
        words: "constructora apartamento nuevo metraje plano pdf foto subir cargar publicar",
        steps: [
          "En Catálogo, pulsa «Revisar y editar» y después «Proyectos de obra gris».",
          "Pulsa «Nuevo proyecto», elige la constructora y escribe el proyecto y el metraje. En «Subir plano», elige una foto, una captura o un PDF.",
          "Pulsa «Guardar y seguir». Queda en revisión: solo lo ven los administradores.",
          "Marca las áreas del plano y, si ese metraje aún no tiene precios, pulsa «Poner precios».",
          "Pulsa «Publicar». Desde ese momento, todo el equipo puede elegirlo al crear un proyecto.",
        ],
        points: [
          "Si la constructora no está en la lista, elige «Nueva constructora…» y escribe su nombre. Para otro metraje de un proyecto que ya existe, usa el mismo nombre de proyecto.",
          "Para publicar hacen falta el plano y sus áreas. Sin precios se puede publicar, pero no cotizar.",
          "En estos apartamentos, el render necesita una foto del espacio.",
        ],
      },
      {
        id: "planos", title: "Marcar las áreas de un plano",
        steps: [
          "En «Proyectos de obra gris», abre el metraje y pulsa «Marcar zonas» o «Editar zonas». También puedes hacerlo debajo del plano, dentro de un proyecto.",
          "Elige el área, toca sus esquinas sobre el plano y pulsa «Cerrar zona».",
          "Cuando estén todas, pulsa «Guardar zonas».",
        ],
        note: "Las áreas sirven para todos los proyectos de ese metraje.",
      },
      {
        id: "corregir-obra-gris", title: "Corregir o retirar un proyecto de obra gris",
        words: "constructora cambiar plano nombre metraje eliminar borrador quitar",
        steps: [
          "En «Proyectos de obra gris», busca el proyecto y abre el metraje.",
          "Pulsa «Editar datos y plano», haz el cambio y pulsa «Guardar».",
        ],
        points: [
          "Si eliges otra constructora, el proyecto pasa a ella con todos sus metrajes. No se puede cuando ya lo usan proyectos de clientes.",
          "Para arreglar un nombre mal escrito, pulsa «Corregir el nombre». Cambia en todos los metrajes de esa constructora.",
          "Si cambias el plano, tienes que marcar las áreas de nuevo, y el render pasa a necesitar una foto del espacio.",
          "El metraje no se puede cambiar cuando ya lo usan proyectos de clientes.",
          "«Retirar de la lista» deja de ofrecerlo. Los proyectos que ya lo tienen siguen igual, y puedes volver a publicarlo.",
          "«Eliminar borrador» borra uno que nunca se publicó. No se puede deshacer.",
        ],
      },
      {
        id: "equipo", title: "Dar, cambiar y quitar accesos",
        words: "asesor invitar rol permisos borrar cuenta contraseña",
        steps: [
          "En Ajustes, pulsa «Crear usuario» y escribe el correo de la persona.",
          "Elige su rol: «Asesor» o «Administrador».",
          "Elige «Enviar invitación por correo» o «Generar enlace para compartir». La persona crea su contraseña al abrir el enlace.",
          "Para cambiar un rol o eliminar una cuenta, entra en «Gestionar equipo».",
        ],
        note: "Al eliminar una cuenta, la persona pierde el acceso y no se puede deshacer. Sus proyectos y cotizaciones se conservan.",
      },
      {
        id: "trabajo", title: "Ver el trabajo del equipo",
        text: "En Proyectos y en Cotizaciones ves lo de todos los asesores y puedes filtrar por responsable. Lo de otras personas se abre como «Solo lectura».",
      },
    ],
  },
];

/** Capítulos que ve cada persona: un asesor no recibe los de administración. */
export const guideChapters = (admin: boolean) => chapters.filter(c => admin || c.group !== "administracion");

/** Todos los textos de un apartado, en el orden en que se leen. */
export const sectionTexts = (s: GuideSection): string[] => [
  s.title, s.text ?? "", ...(s.steps ?? []), ...(s.rows ?? []).flatMap(r => [r.term, r.text]), ...(s.points ?? []), s.note ?? "",
].filter(Boolean);

/** Minúsculas sin tildes ni signos, con un espacio delante de cada palabra. */
const plain = (value: string) => ` ${value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
export type GuideResult = { chapter: GuideChapter; section: GuideSection; excerpt: string };

/** «precios» encuentra también «precio», y «cotizaciones», «cotización». */
const root = (word: string) => word.length > 6 && word.endsWith("es") ? word.slice(0, -2) : word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;

/** Busca sin importar tildes, mayúsculas, plurales ni orden. Si ningún apartado tiene todas las palabras, muestra los que tienen más. */
export function searchGuide(query: string, admin: boolean): GuideResult[] {
  const phrase = plain(query);
  const words = [...new Set(phrase.split(" ").filter(Boolean).map(root))];
  if (!words.length) return [];
  const has = (text: string) => words.filter(word => text.includes(` ${word}`)).length;
  const found = guideChapters(admin).flatMap(chapter => chapter.sections.map(section => {
    const texts = sectionTexts(section).map(text => ({ text, key: plain(text) }));
    const title = plain(`${chapter.title} ${section.title}`);
    const hits = has([title, section.words ? plain(section.words) : "", ...texts.map(t => t.key)].join(""));
    // Primero lo que está en un título, después un aviso con ese nombre, la frase tal cual y las palabras sueltas.
    const body = texts.slice(1);
    const weight = (key: string) => Number(key.includes(phrase)) * 10 + has(key);
    const best = body.reduce((a, b) => (weight(b.key) > weight(a.key) ? b : a), body[0]);
    const named = section.rows?.some(r => plain(r.term).includes(phrase));
    const score = (has(title) === words.length ? 4 : 0) + (body.some(t => t.key.includes(phrase)) ? 2 : 0) + (named ? 1 : 0) + has(best.key) / words.length;
    // El término de una fila solo se entiende con su explicación.
    const row = section.rows?.find(r => r.term === best.text || r.text === best.text);
    return { chapter, section, excerpt: row ? `${row.term}: ${row.text}` : best.text, score, hits };
  }));
  const most = Math.max(...found.map(f => f.hits));
  return found.filter(f => most && f.hits === most).sort((a, b) => b.score - a.score)
    .map(({ chapter, section, excerpt }) => ({ chapter, section, excerpt }));
}

/** Texto del botón que lleva a la pantalla del capítulo, según haya o no un proyecto abierto. */
export function goLabel(target: GuideTarget, project: "none" | "measured" | "planned"): string {
  const open = project !== "none";
  switch (target) {
    case "measures": return !open ? "Ir a Proyectos" : project === "planned" ? "Ir al plano" : "Ir a las medidas";
    case "materials": return open ? "Ir a los acabados" : "Ir a Proyectos";
    case "visual": return open ? "Ir al render" : "Ir a Proyectos";
    case "quote": return open ? "Ir a la cotización" : "Ir a Cotizaciones";
    case "issued": return "Ver las emitidas";
    case "catalog": return "Ir al Catálogo";
    case "settings": return "Ir a Ajustes";
    case "account": return "Ir a Mi cuenta";
    default: return "Ir a Proyectos";
  }
}

export type GuideScreen = {
  view: View;
  /** Hay un proyecto propio abierto. */
  project?: boolean;
  /** Pestaña abierta del ambiente. */
  task?: string | null;
  /** La cotización del proyecto está abierta. */
  quote?: boolean;
  /** Se están viendo cotizaciones emitidas. */
  issued?: boolean;
};
/** Capítulo que explica la pantalla que se está viendo. */
export function chapterFor({ view, project, task, quote, issued }: GuideScreen, admin: boolean): GuideTopic {
  if (project) return quote ? "precios" : task === "materials" ? "acabados" : task === "visual" ? "render" : "ambientes";
  if (view === "Proyectos") return "proyecto";
  if (view === "Cotizaciones") return issued ? "emitir" : "precios";
  if (view === "Catálogo") return admin ? "administrar" : "acabados";
  if (view === "Ajustes") return admin ? "administrar" : "inicio";
  return view === "Usuarios" ? "cuenta" : "inicio";
}
