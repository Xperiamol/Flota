use crate::task::Background;
use flota_core::obsidian::{Field, Parser};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
pub struct ObsidianText {
    pub text: String,
    pub fallback_title: String,
}

#[napi(object, object_from_js = false)]
pub struct ObsidianImage {
    #[napi(js_name = "type")]
    pub kind: String,
    pub original: String,
    pub path: String,
    pub alt: String,
}

type TextOrList = Either<String, Vec<String>>;

#[napi(object, object_from_js = false)]
pub struct ObsidianNote {
    pub title: TextOrList,
    pub content: String,
    pub tags: String,
    pub front_matter: Option<Vec<Vec<TextOrList>>>,
    pub images: Vec<ObsidianImage>,
}

fn field_value(field: Field) -> TextOrList {
    match field {
        Field::Text(text) => Either::A(text),
        Field::List(list) => Either::B(list),
    }
}

#[napi(catch_unwind, ts_return_type = "Promise<ObsidianNote[]>")]
pub fn parse_obsidian_notes(
    files: Vec<ObsidianText>,
    convert_links: bool,
    image_extensions: Vec<String>,
    windows_paths: bool,
) -> AsyncTask<Background<Vec<ObsidianNote>>> {
    Background::new(move || {
        let parser = Parser {
            convert_links,
            image_extensions,
            windows_paths,
        };
        Ok(files
            .into_iter()
            .map(|file| {
                let note = parser.parse(&file.text, file.fallback_title);
                ObsidianNote {
                    title: field_value(note.title),
                    content: note.content,
                    tags: note.tags,
                    front_matter: note.front_matter.map(|fields| {
                        fields
                            .into_iter()
                            .map(|(key, value)| vec![Either::A(key), field_value(value)])
                            .collect()
                    }),
                    images: note
                        .images
                        .into_iter()
                        .map(|image| ObsidianImage {
                            kind: image.kind.to_owned(),
                            original: image.original,
                            path: image.path,
                            alt: image.alt,
                        })
                        .collect(),
                }
            })
            .collect())
    })
}
