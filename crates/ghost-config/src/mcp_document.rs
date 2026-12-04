//! A JSON object read with its values borrowed raw, refusing duplicate keys: declarations read a
//! configuration file's MCP entries through it without parsing the values they do not need.
use serde::{
    Deserialize,
    de::{MapAccess, Visitor},
};
use serde_json::value::RawValue;

pub(crate) struct RawObject<'a>(pub(crate) Vec<(String, &'a RawValue)>);

impl<'de> Deserialize<'de> for RawObject<'de> {
    fn deserialize<D: serde::Deserializer<'de>>(
        deserializer: D,
    ) -> std::result::Result<Self, D::Error> {
        struct ObjectVisitor;
        impl<'de> Visitor<'de> for ObjectVisitor {
            type Value = RawObject<'de>;
            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("a JSON object with unique keys")
            }
            fn visit_map<A: MapAccess<'de>>(
                self,
                mut map: A,
            ) -> std::result::Result<Self::Value, A::Error> {
                let mut values = Vec::new();
                let mut keys = std::collections::HashSet::new();
                while let Some((key, value)) = map.next_entry::<String, &'de RawValue>()? {
                    if !keys.insert(key.clone()) {
                        return Err(serde::de::Error::custom("duplicate JSON key"));
                    }
                    values.push((key, value));
                }
                Ok(RawObject(values))
            }
        }
        deserializer.deserialize_map(ObjectVisitor)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_keys_are_refused_and_values_stay_raw() {
        let object: RawObject<'_> =
            serde_json::from_str(r#"{ "a": {"command":"x"}, "b" : 1e2 }"#).unwrap();
        assert_eq!(object.0.len(), 2);
        assert_eq!(object.0[1].1.get(), "1e2");
        assert!(serde_json::from_str::<RawObject<'_>>(r#"{"a":1,"a":2}"#).is_err());
    }
}
